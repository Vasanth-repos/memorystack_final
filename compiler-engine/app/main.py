"""FastAPI application factory for the standalone multi-language compiler engine."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator, Optional

from fastapi import FastAPI, HTTPException, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app import __version__
from app.api.compiler import router as compiler_router
from app.core.config import Settings, get_settings
from app.core.security import (
    DuplicateSubmissionGuard,
    ExecutionConcurrencyLimiter,
    RequestSizeLimitMiddleware,
    SecurityHeadersMiddleware,
    SlidingWindowRateLimiter,
    redact_secrets,
)
from app.services.execution_service import ExecutionService
from app.services.judge0_service import Judge0Error, Judge0Service
from app.services.language_service import LanguageService, UnsupportedLanguageError
from app.services.problem_runner import ProblemRunnerService

logger = logging.getLogger(__name__)


def create_app(
    settings: Optional[Settings] = None,
    judge0_service: Optional[Judge0Service] = None,
) -> FastAPI:
    cfg = settings or get_settings()

    logging.basicConfig(
        level=getattr(logging, cfg.LOG_LEVEL.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
    )

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        logger.info("Starting %s v%s (Judge0: %s)", cfg.APP_NAME, __version__, cfg.JUDGE0_BASE_URL)
        if cfg.is_public_judge0():
            logger.warning(
                "JUDGE0_BASE_URL points to public ce.judge0.com (rate-limited). "
                "Deploy self-hosted Judge0 CE for production workloads."
            )
        yield
        await app.state.judge0_service.close()
        logger.info("Shutdown complete.")

    app = FastAPI(
        title=cfg.APP_NAME,
        version=__version__,
        description=(
            "Standalone, reusable multi-language compiler and LeetCode-style problem execution engine "
            "powered by Judge0 Community Edition. Supports C++, Java, Python 3, PHP, Ruby, "
            "JavaScript (Node.js), C, and Go."
        ),
        lifespan=lifespan,
    )

    # Wire shared services on app.state (clean DI, easy to override in tests)
    j0 = judge0_service or Judge0Service(cfg)
    lang_svc = LanguageService(cfg, j0)
    rate_limiter = SlidingWindowRateLimiter(cfg.RATE_LIMIT_REQUESTS_PER_MINUTE)
    concurrency_limiter = ExecutionConcurrencyLimiter(
        cfg.MAX_CONCURRENT_EXECUTIONS,
        cfg.CONCURRENCY_WAIT_TIMEOUT_SECONDS,
    )
    duplicate_guard = DuplicateSubmissionGuard(cfg.DUPLICATE_SUBMISSION_WINDOW_SECONDS)
    exec_svc = ExecutionService(cfg, j0, lang_svc, concurrency_limiter, duplicate_guard)
    runner_svc = ProblemRunnerService(cfg, exec_svc, lang_svc)

    app.state.settings = cfg
    app.state.judge0_service = j0
    app.state.language_service = lang_svc
    app.state.rate_limiter = rate_limiter
    app.state.concurrency_limiter = concurrency_limiter
    app.state.duplicate_guard = duplicate_guard
    app.state.execution_service = exec_svc
    app.state.problem_runner = runner_svc

    # Middleware
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestSizeLimitMiddleware, max_bytes=cfg.MAX_REQUEST_SIZE_BYTES)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.CORS_ORIGINS,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "X-API-Key", "Idempotency-Key"],
    )

    # Exception handlers (structured JSON, never leak secrets or raw stack traces)
    @app.exception_handler(UnsupportedLanguageError)
    async def unsupported_language_handler(request: Request, exc: UnsupportedLanguageError) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_400_BAD_REQUEST,
            content={
                "error": "unsupported_language",
                "message": str(exc),
                "details": {
                    "requested": exc.requested,
                    "supported": sorted(exc.available_keys),
                },
            },
        )

    @app.exception_handler(Judge0Error)
    async def judge0_error_handler(request: Request, exc: Judge0Error) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code or status.HTTP_502_BAD_GATEWAY,
            content={
                "error": exc.error_code,
                "message": redact_secrets(exc.message, cfg),
            },
        )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
        if isinstance(exc.detail, dict):
            content = exc.detail
        else:
            content = {"error": "http_error", "message": redact_secrets(str(exc.detail), cfg)}
        return JSONResponse(
            status_code=exc.status_code,
            content=content,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
        cleaned_errors = []
        for err in exc.errors():
            cleaned_errors.append(
                {
                    "field": ".".join(str(loc) for loc in err.get("loc", []) if loc != "body"),
                    "message": err.get("msg", "Invalid value"),
                    "type": err.get("type", "validation_error"),
                }
            )
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={
                "error": "validation_error",
                "message": "Invalid request payload.",
                "details": {"errors": cleaned_errors},
            },
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled exception: %s", redact_secrets(str(exc), cfg))
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "error": "internal_server_error",
                "message": "An unexpected internal error occurred.",
            },
        )

    @app.get("/", tags=["Service Info"], summary="Service metadata")
    async def root() -> dict[str, object]:
        return {
            "service": cfg.APP_NAME,
            "version": __version__,
            "docs_url": "/docs",
            "health_url": "/api/compiler/health",
            "languages_url": "/api/compiler/languages",
        }

    app.include_router(compiler_router)
    return app


app = create_app()
