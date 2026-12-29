"""FastAPI endpoints for multi-language code execution and problem testing."""

from __future__ import annotations

import re
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status

from app import __version__
from app.core.config import Settings
from app.core.security import (
    ExecutionConcurrencyLimiter,
    SlidingWindowRateLimiter,
    get_client_identifier,
    verify_inbound_api_key,
)
from app.schemas.execution import (
    ErrorResponse,
    ExecuteRequest,
    ExecutionResponse,
    HealthResponse,
    LanguagesResponse,
)
from app.schemas.problem import RunTestsRequest, RunTestsResponse
from app.services.execution_service import ExecutionService
from app.services.judge0_service import Judge0Service
from app.services.language_service import LanguageService, get_required_language_keys
from app.services.problem_runner import ProblemRunnerService

router = APIRouter(prefix="/api/compiler", tags=["Compiler Engine"])

_TOKEN_RE = re.compile(r"^[A-Za-z0-9\-_]{8,128}$")


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def get_judge0_dep(request: Request) -> Judge0Service:
    return request.app.state.judge0_service


def get_language_dep(request: Request) -> LanguageService:
    return request.app.state.language_service


def get_execution_dep(request: Request) -> ExecutionService:
    return request.app.state.execution_service


def get_problem_runner_dep(request: Request) -> ProblemRunnerService:
    return request.app.state.problem_runner


def get_rate_limiter_dep(request: Request) -> SlidingWindowRateLimiter:
    return request.app.state.rate_limiter


def get_concurrency_dep(request: Request) -> ExecutionConcurrencyLimiter:
    return request.app.state.concurrency_limiter


async def enforce_auth(
    request: Request,
    settings: Settings = Depends(get_settings_dep),
) -> None:
    verify_inbound_api_key(request, settings)


async def enforce_rate_limit(
    request: Request,
    limiter: SlidingWindowRateLimiter = Depends(get_rate_limiter_dep),
) -> None:
    client_key = get_client_identifier(request)
    allowed, retry_after = await limiter.check(client_key)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                "error": "rate_limit_exceeded",
                "message": "Too many requests. Please wait before retrying.",
                "details": {"retry_after_seconds": retry_after},
            },
            headers={"Retry-After": str(retry_after)},
        )


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Check compiler engine and Judge0 health",
)
async def health_check(
    settings: Settings = Depends(get_settings_dep),
    judge0: Judge0Service = Depends(get_judge0_dep),
    languages: LanguageService = Depends(get_language_dep),
    concurrency: ExecutionConcurrencyLimiter = Depends(get_concurrency_dep),
) -> HealthResponse:
    reachable, version, latency_ms, err_msg = await judge0.health_check()
    required = get_required_language_keys()
    resolved_count = 0
    missing: list[str] = list(required)
    details: dict[str, object] = {}

    if err_msg:
        details["judge0_error"] = err_msg

    if reachable:
        try:
            lang_resp = await languages.get_languages_response(force_refresh=False)
            resolved_count = lang_resp.count
            missing = lang_resp.missing_languages
        except Exception as exc:
            details["language_resolution_error"] = str(exc)

    if reachable and not missing:
        overall = "healthy"
    elif reachable:
        overall = "degraded"
    else:
        overall = "unhealthy"

    if settings.is_public_judge0():
        details["notice"] = (
            "Using public ce.judge0.com endpoint. For production workloads, deploy self-hosted Judge0 CE via docker-compose.yml."
        )

    return HealthResponse(
        status=overall,
        service=settings.APP_NAME,
        version=__version__,
        judge0_reachable=reachable,
        judge0_url=settings.JUDGE0_BASE_URL,
        judge0_is_public=settings.is_public_judge0(),
        judge0_version=version,
        judge0_latency_ms=latency_ms,
        resolved_languages_count=resolved_count,
        required_languages_count=len(required),
        missing_languages=missing,
        active_executions=concurrency.active_count,
        max_concurrent_executions=concurrency.max_concurrent,
        details=details,
    )


@router.get(
    "/languages",
    response_model=LanguagesResponse,
    responses={502: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
    summary="List the 8 supported languages with dynamically resolved Judge0 IDs",
)
async def list_languages(
    refresh: bool = Query(default=False, description="Force refresh from Judge0 /languages endpoint"),
    _: None = Depends(enforce_auth),
    languages: LanguageService = Depends(get_language_dep),
) -> LanguagesResponse:
    return await languages.get_languages_response(force_refresh=refresh)


@router.post(
    "/execute",
    response_model=ExecutionResponse,
    responses={
        202: {"model": ExecutionResponse, "description": "Submission queued or still processing"},
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
        413: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
        502: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
    summary="Compile and execute source code (Mode A: Standard Program Execution)",
)
async def execute_code(
    payload: ExecuteRequest,
    request: Request,
    response: Response,
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
    _: None = Depends(enforce_auth),
    __: None = Depends(enforce_rate_limit),
    execution: ExecutionService = Depends(get_execution_dep),
) -> ExecutionResponse:
    client_key = get_client_identifier(request)
    result = await execution.execute(
        payload,
        client_key=client_key,
        idempotency_key=idempotency_key.strip() if idempotency_key else None,
    )
    if not result.is_finished:
        response.status_code = status.HTTP_202_ACCEPTED
    return result


@router.get(
    "/submission/{token}",
    response_model=ExecutionResponse,
    responses={
        202: {"model": ExecutionResponse, "description": "Submission is still queued or processing"},
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        502: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
    summary="Poll an asynchronous execution submission by token",
)
async def get_submission(
    token: str,
    response: Response,
    _: None = Depends(enforce_auth),
    execution: ExecutionService = Depends(get_execution_dep),
) -> ExecutionResponse:
    cleaned = token.strip()
    if not _TOKEN_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": "invalid_token",
                "message": "Submission token format is invalid.",
            },
        )
    result = await execution.get_submission(cleaned)
    if not result.is_finished:
        response.status_code = status.HTTP_202_ACCEPTED
    return result


@router.post(
    "/run-tests",
    response_model=RunTestsResponse,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        413: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
        502: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
    summary="Run public and hidden test cases (Mode A: stdio or Mode B: function harness)",
)
async def run_tests(
    payload: RunTestsRequest,
    _: None = Depends(enforce_auth),
    __: None = Depends(enforce_rate_limit),
    runner: ProblemRunnerService = Depends(get_problem_runner_dep),
) -> RunTestsResponse:
    return await runner.run_tests(payload)
