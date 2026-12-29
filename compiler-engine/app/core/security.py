"""Security, rate limiting, concurrency control, and duplicate-submission protection."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import time
from collections import deque
from dataclasses import dataclass
from typing import Optional

from fastapi import HTTPException, Request, status
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse, Response

from app.core.config import Settings


class SlidingWindowRateLimiter:
    """Thread/async-safe per-client sliding window rate limiter (60-second window)."""

    def __init__(self, max_requests_per_minute: int) -> None:
        self.max_requests = max_requests_per_minute
        self.window_seconds = 60.0
        self._hits: dict[str, deque[float]] = {}
        self._lock = asyncio.Lock()

    async def check(self, client_key: str) -> tuple[bool, int]:
        """Return (allowed, retry_after_seconds)."""
        now = time.monotonic()
        cutoff = now - self.window_seconds
        async with self._lock:
            bucket = self._hits.setdefault(client_key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.max_requests:
                retry_after = max(1, int(bucket[0] + self.window_seconds - now) + 1)
                return False, retry_after
            bucket.append(now)
            # Periodic cleanup of idle buckets
            if len(self._hits) > 1000:
                stale = [k for k, v in self._hits.items() if not v or v[-1] <= cutoff]
                for key in stale:
                    self._hits.pop(key, None)
            return True, 0


@dataclass
class CachedSubmissionRef:
    token: str
    created_at: float
    in_flight: bool = True


class DuplicateSubmissionGuard:
    """Prevents rapid duplicate submissions and supports Idempotency-Key reuse."""

    def __init__(self, window_seconds: float) -> None:
        self.window_seconds = window_seconds
        self._entries: dict[str, CachedSubmissionRef] = {}
        self._lock = asyncio.Lock()

    @staticmethod
    def build_fingerprint(
        language: str,
        source_code: str,
        stdin: str,
        client_key: str,
        idempotency_key: Optional[str] = None,
    ) -> str:
        if idempotency_key:
            raw = f"idem:{client_key}:{idempotency_key}".encode("utf-8")
        else:
            raw = (
                f"fp:{client_key}:{language}:{len(source_code)}:"
                f"{source_code}\x00{stdin}"
            ).encode("utf-8", errors="replace")
        return hashlib.sha256(raw).hexdigest()

    async def check_and_reserve(
        self, fingerprint: str, is_idempotency_key: bool
    ) -> tuple[bool, Optional[str]]:
        """
        Return (should_reject_or_reuse, existing_token).
        - If an entry is active inside the window:
          - For idempotency keys: returns (True, existing_token)
          - For implicit content fingerprints: returns (True, existing_token) if still in flight
            or created within window_seconds.
        - Otherwise reserves the key and returns (False, None).
        """
        if self.window_seconds <= 0 and not is_idempotency_key:
            return False, None

        now = time.monotonic()
        effective_window = max(self.window_seconds, 60.0) if is_idempotency_key else self.window_seconds
        async with self._lock:
            self._prune(now, max(self.window_seconds, 60.0))
            existing = self._entries.get(fingerprint)
            if existing is not None:
                age = now - existing.created_at
                if existing.in_flight or age < effective_window:
                    return True, existing.token
            self._entries[fingerprint] = CachedSubmissionRef(token="", created_at=now, in_flight=True)
            return False, None

    async def complete(self, fingerprint: str, token: str) -> None:
        async with self._lock:
            entry = self._entries.get(fingerprint)
            if entry is not None:
                entry.token = token
                entry.in_flight = False
                entry.created_at = time.monotonic()

    async def release(self, fingerprint: str) -> None:
        async with self._lock:
            self._entries.pop(fingerprint, None)

    def _prune(self, now: float, max_age: float) -> None:
        if len(self._entries) < 500:
            return
        stale = [
            key
            for key, ref in self._entries.items()
            if (not ref.in_flight) and (now - ref.created_at > max_age)
        ]
        for key in stale:
            self._entries.pop(key, None)


class ExecutionConcurrencyLimiter:
    """Bounds concurrent upstream execution calls."""

    def __init__(self, max_concurrent: int, wait_timeout_seconds: float) -> None:
        self._semaphore = asyncio.Semaphore(max_concurrent)
        self._wait_timeout = wait_timeout_seconds
        self.max_concurrent = max_concurrent
        self._active = 0
        self._lock = asyncio.Lock()

    @property
    def active_count(self) -> int:
        return self._active

    async def acquire(self) -> bool:
        try:
            await asyncio.wait_for(self._semaphore.acquire(), timeout=self._wait_timeout)
        except asyncio.TimeoutError:
            return False
        async with self._lock:
            self._active += 1
        return True

    async def release(self) -> None:
        async with self._lock:
            self._active = max(0, self._active - 1)
        self._semaphore.release()


def get_client_identifier(request: Request) -> str:
    """Extract client IP safely (first X-Forwarded-For hop when behind proxy)."""
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def verify_inbound_api_key(request: Request, settings: Settings) -> None:
    """Validate optional inbound X-API-Key header using constant-time comparison."""
    expected = settings.COMPILER_API_KEY.strip()
    if not expected:
        return
    provided = request.headers.get("x-api-key", "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "error": "unauthorized",
                "message": "Missing or invalid X-API-Key header.",
            },
        )


def redact_secrets(text: str, settings: Settings) -> str:
    """Scrub configured credentials and sensitive keys before returning/logging errors."""
    if not text:
        return text
    redacted = text
    for secret in (
        settings.JUDGE0_API_KEY,
        settings.JUDGE0_AUTH_TOKEN,
        settings.COMPILER_API_KEY,
    ):
        if secret:
            redacted = redacted.replace(secret, "[REDACTED]")
    return redacted


class RequestSizeLimitMiddleware(BaseHTTPMiddleware):
    """Reject oversized HTTP request bodies before JSON parsing."""

    def __init__(self, app, max_bytes: int) -> None:  # type: ignore[no-untyped-def]
        super().__init__(app)
        self.max_bytes = max_bytes

    async def dispatch(self, request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        content_length = request.headers.get("content-length")
        if content_length is not None:
            try:
                if int(content_length) > self.max_bytes:
                    return JSONResponse(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        content={
                            "error": "payload_too_large",
                            "message": f"Request body exceeds maximum allowed size of {self.max_bytes} bytes.",
                        },
                    )
            except ValueError:
                return JSONResponse(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    content={
                        "error": "invalid_content_length",
                        "message": "Invalid Content-Length header.",
                    },
                )

        if request.method in ("POST", "PUT", "PATCH"):
            body = await request.body()
            if len(body) > self.max_bytes:
                return JSONResponse(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    content={
                        "error": "payload_too_large",
                        "message": f"Request body exceeds maximum allowed size of {self.max_bytes} bytes.",
                    },
                )

        return await call_next(request)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Add conservative security headers to every API response."""

    async def dispatch(self, request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Cache-Control", "no-store")
        return response
