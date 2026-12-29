"""Asynchronous HTTPX client for Judge0 Community Edition."""

from __future__ import annotations

import asyncio
import base64
import logging
import time
from dataclasses import dataclass
from typing import Any, Optional

import httpx

from app.core.config import Settings
from app.core.security import redact_secrets

logger = logging.getLogger(__name__)


class Judge0Error(Exception):
    """Base error for upstream Judge0 communication failures."""

    def __init__(self, message: str, status_code: Optional[int] = None, error_code: str = "judge0_error") -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code


class Judge0UnavailableError(Judge0Error):
    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=503, error_code="execution_service_unavailable")


class Judge0NetworkError(Judge0Error):
    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=502, error_code="network_failure")


class Judge0SubmissionNotFoundError(Judge0Error):
    def __init__(self, token: str) -> None:
        super().__init__(
            f"Submission token '{token}' was not found on Judge0.",
            status_code=404,
            error_code="submission_not_found",
        )


@dataclass
class Judge0SubmissionPayload:
    source_code: str
    language_id: int
    stdin: str = ""
    expected_output: Optional[str] = None
    cpu_time_limit: Optional[float] = None
    wall_time_limit: Optional[float] = None
    memory_limit_kb: Optional[int] = None
    stack_limit_kb: Optional[int] = None
    max_processes_and_threads: Optional[int] = None
    max_file_size_kb: Optional[int] = None


def encode_b64(value: str) -> str:
    return base64.b64encode(value.encode("utf-8", errors="replace")).decode("ascii")


def decode_b64(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    if value == "":
        return ""
    try:
        # Judge0 occasionally wraps base64 lines with '\n'
        return base64.b64decode(value).decode("utf-8", errors="replace")
    except Exception:
        return value


class Judge0Service:
    """Async Judge0 CE client using base64 encoding and bounded retry/polling."""

    _SUBMISSION_FIELDS = (
        "token,status,stdout,stderr,compile_output,message,"
        "time,memory,exit_code,exit_signal,language_id"
    )

    def __init__(self, settings: Settings, client: Optional[httpx.AsyncClient] = None) -> None:
        self.settings = settings
        self._owns_client = client is None
        self._client: Optional[httpx.AsyncClient] = client

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(
                base_url=self.settings.JUDGE0_BASE_URL,
                headers=self.settings.build_judge0_headers(),
                timeout=httpx.Timeout(self.settings.JUDGE0_HTTP_TIMEOUT_SECONDS),
                follow_redirects=False,
            )
        return self._client

    async def close(self) -> None:
        if self._owns_client and self._client is not None:
            await self._client.aclose()
            self._client = None

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: Optional[dict[str, Any]] = None,
        json_body: Optional[dict[str, Any]] = None,
        retry_on_error: bool = True,
    ) -> httpx.Response:
        client = self._get_client()
        attempts = (self.settings.JUDGE0_MAX_RETRIES + 1) if retry_on_error else 1
        last_exc: Optional[Exception] = None

        for attempt in range(1, attempts + 1):
            try:
                response = await client.request(method, path, params=params, json=json_body)
                if response.status_code in (502, 503, 504, 429) and attempt < attempts:
                    await asyncio.sleep(self.settings.JUDGE0_RETRY_BACKOFF_SECONDS * attempt)
                    continue
                return response
            except httpx.TimeoutException as exc:
                last_exc = exc
                logger.warning("Judge0 timeout (%s %s, attempt %d/%d)", method, path, attempt, attempts)
                if attempt < attempts:
                    await asyncio.sleep(self.settings.JUDGE0_RETRY_BACKOFF_SECONDS * attempt)
                    continue
                raise Judge0NetworkError(
                    redact_secrets("Timed out communicating with execution engine.", self.settings)
                ) from exc
            except httpx.ConnectError as exc:
                last_exc = exc
                logger.warning("Judge0 connection error (%s %s, attempt %d/%d)", method, path, attempt, attempts)
                if attempt < attempts:
                    await asyncio.sleep(self.settings.JUDGE0_RETRY_BACKOFF_SECONDS * attempt)
                    continue
                raise Judge0UnavailableError(
                    "Execution engine is currently unreachable."
                ) from exc
            except httpx.HTTPError as exc:
                last_exc = exc
                logger.warning("Judge0 HTTP error (%s %s): %s", method, path, redact_secrets(str(exc), self.settings))
                raise Judge0NetworkError(
                    "Network error while communicating with execution engine."
                ) from exc

        raise Judge0UnavailableError(
            redact_secrets(f"Execution engine request failed: {last_exc}", self.settings)
        )

    async def health_check(self) -> tuple[bool, Optional[str], Optional[float], Optional[str]]:
        """
        Check Judge0 availability via GET /about.
        Returns (reachable, version, latency_ms, error_message).
        """
        start = time.perf_counter()
        try:
            response = await self._request("GET", "/about", retry_on_error=False)
            latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
            if response.status_code == 200:
                data = response.json()
                version = str(data.get("version")) if isinstance(data, dict) and data.get("version") else None
                return True, version, latency_ms, None
            return False, None, latency_ms, f"Judge0 returned HTTP {response.status_code}"
        except Judge0Error as exc:
            latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
            return False, None, latency_ms, exc.message
        except Exception as exc:
            latency_ms = round((time.perf_counter() - start) * 1000.0, 2)
            return False, None, latency_ms, redact_secrets(str(exc), self.settings)

    async def fetch_languages(self) -> list[dict[str, Any]]:
        """Fetch live supported languages list from Judge0 GET /languages."""
        response = await self._request("GET", "/languages")
        if response.status_code >= 500:
            raise Judge0UnavailableError(
                f"Execution engine failed to return languages (HTTP {response.status_code})."
            )
        if response.status_code != 200:
            raise Judge0Error(
                f"Failed to fetch languages from Judge0 (HTTP {response.status_code}).",
                status_code=502,
            )
        data = response.json()
        if not isinstance(data, list):
            raise Judge0Error("Unexpected response format from Judge0 /languages endpoint.", status_code=502)
        return [item for item in data if isinstance(item, dict) and "id" in item and "name" in item]

    async def create_submission(self, payload: Judge0SubmissionPayload) -> str:
        """Create an asynchronous submission in Judge0 and return its token."""
        body: dict[str, Any] = {
            "source_code": encode_b64(payload.source_code),
            "language_id": payload.language_id,
            "stdin": encode_b64(payload.stdin),
        }
        if payload.expected_output is not None:
            body["expected_output"] = encode_b64(payload.expected_output)
        if payload.cpu_time_limit is not None:
            body["cpu_time_limit"] = payload.cpu_time_limit
        if payload.wall_time_limit is not None:
            body["wall_time_limit"] = payload.wall_time_limit
        if payload.memory_limit_kb is not None:
            body["memory_limit"] = payload.memory_limit_kb
        if payload.stack_limit_kb is not None:
            body["stack_limit"] = payload.stack_limit_kb
        if payload.max_processes_and_threads is not None:
            body["max_processes_and_threads"] = payload.max_processes_and_threads
        if payload.max_file_size_kb is not None:
            body["max_file_size"] = payload.max_file_size_kb

        response = await self._request(
            "POST",
            "/submissions",
            params={"base64_encoded": "true", "wait": "false"},
            json_body=body,
            retry_on_error=True,
        )

        if response.status_code in (400, 422):
            detail = self._safe_extract_error(response)
            raise Judge0Error(
                f"Execution engine rejected submission: {detail}",
                status_code=422,
                error_code="invalid_submission",
            )
        if response.status_code == 401 or response.status_code == 403:
            raise Judge0Error(
                "Execution engine authentication failed. Check server Judge0 credentials.",
                status_code=502,
                error_code="upstream_auth_failed",
            )
        if response.status_code == 429:
            raise Judge0Error(
                "Execution engine rate limit reached. Please retry shortly.",
                status_code=429,
                error_code="upstream_rate_limited",
            )
        if response.status_code not in (200, 201):
            raise Judge0UnavailableError(
                f"Execution engine returned HTTP {response.status_code} while creating submission."
            )

        data = response.json()
        token = data.get("token") if isinstance(data, dict) else None
        if not token or not isinstance(token, str):
            raise Judge0Error("Judge0 did not return a valid submission token.", status_code=502)
        return token

    async def get_submission(self, token: str) -> dict[str, Any]:
        """Fetch and base64-decode a submission result from Judge0."""
        response = await self._request(
            "GET",
            f"/submissions/{token}",
            params={"base64_encoded": "true", "fields": self._SUBMISSION_FIELDS},
            retry_on_error=True,
        )

        if response.status_code == 404:
            raise Judge0SubmissionNotFoundError(token)
        if response.status_code == 401 or response.status_code == 403:
            raise Judge0Error(
                "Execution engine authentication failed. Check server Judge0 credentials.",
                status_code=502,
                error_code="upstream_auth_failed",
            )
        if response.status_code == 429:
            raise Judge0Error(
                "Execution engine rate limit reached while polling submission.",
                status_code=429,
                error_code="upstream_rate_limited",
            )
        if response.status_code != 200:
            raise Judge0UnavailableError(
                f"Execution engine returned HTTP {response.status_code} while fetching submission."
            )

        raw = response.json()
        if not isinstance(raw, dict):
            raise Judge0Error("Unexpected submission payload from Judge0.", status_code=502)

        return {
            "token": raw.get("token") or token,
            "language_id": raw.get("language_id"),
            "status": raw.get("status") or {"id": 13, "description": "Internal Error"},
            "stdout": decode_b64(raw.get("stdout")),
            "stderr": decode_b64(raw.get("stderr")),
            "compile_output": decode_b64(raw.get("compile_output")),
            "message": decode_b64(raw.get("message")),
            "time": raw.get("time"),
            "memory": raw.get("memory"),
            "exit_code": raw.get("exit_code"),
            "exit_signal": raw.get("exit_signal"),
        }

    async def poll_submission(self, token: str, max_wait_seconds: Optional[float] = None) -> dict[str, Any]:
        """
        Poll a Judge0 submission with bounded backoff until finished (status_id >= 3)
        or max_wait_seconds elapses. Never blocks indefinitely.
        """
        wait_budget = min(
            max_wait_seconds if max_wait_seconds is not None else self.settings.JUDGE0_MAX_WAIT_SECONDS,
            self.settings.JUDGE0_MAX_WAIT_SECONDS,
        )
        deadline = time.monotonic() + wait_budget
        interval = self.settings.JUDGE0_POLL_INTERVAL_SECONDS
        max_interval = self.settings.JUDGE0_POLL_MAX_INTERVAL_SECONDS

        latest: Optional[dict[str, Any]] = None
        while True:
            latest = await self.get_submission(token)
            status_obj = latest.get("status") or {}
            status_id = int(status_obj.get("id", 0))
            if status_id >= 3:
                return latest

            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return latest

            await asyncio.sleep(min(interval, remaining))
            interval = min(interval * 1.35, max_interval)

    def _safe_extract_error(self, response: httpx.Response) -> str:
        try:
            body = response.json()
            if isinstance(body, dict):
                return redact_secrets(str(body.get("error") or body.get("message") or body), self.settings)[:300]
        except Exception:
            pass
        return redact_secrets(response.text[:300], self.settings)
