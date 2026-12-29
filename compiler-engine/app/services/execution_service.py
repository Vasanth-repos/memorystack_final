"""Core execution orchestration: validation, limits, concurrency, dedup, diagnostics."""

from __future__ import annotations

import logging
from typing import Optional

from fastapi import HTTPException, status

from app.core.config import Settings
from app.core.diagnostics import classify_execution_status, extract_diagnostics
from app.core.security import DuplicateSubmissionGuard, ExecutionConcurrencyLimiter
from app.schemas.execution import (
    ExecuteRequest,
    ExecutionLimits,
    ExecutionResponse,
    ExecutionStatus,
    Judge0StatusInfo,
)
from app.services.judge0_service import Judge0Service, Judge0SubmissionPayload
from app.services.language_service import LanguageService

logger = logging.getLogger(__name__)


def _parse_float(value: object) -> Optional[float]:
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _parse_int(value: object) -> Optional[int]:
    if value is None:
        return None
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None


def _truncate_text(text: Optional[str], max_bytes: int) -> tuple[Optional[str], bool]:
    if text is None:
        return None, False
    encoded = text.encode("utf-8", errors="replace")
    if len(encoded) <= max_bytes:
        return text, False
    truncated = encoded[:max_bytes].decode("utf-8", errors="ignore")
    return truncated + "\n... [output truncated]", True


class ExecutionService:
    """High-level execution engine sitting cleanly above Judge0Service."""

    def __init__(
        self,
        settings: Settings,
        judge0_service: Judge0Service,
        language_service: LanguageService,
        concurrency_limiter: ExecutionConcurrencyLimiter,
        duplicate_guard: DuplicateSubmissionGuard,
    ) -> None:
        self.settings = settings
        self.judge0 = judge0_service
        self.languages = language_service
        self.concurrency = concurrency_limiter
        self.duplicates = duplicate_guard

    def resolve_limits(self, requested: Optional[ExecutionLimits]) -> tuple[float, float, int, int, int]:
        """Clamp user-supplied limits to hard server ceilings."""
        cpu = min(
            requested.cpu_time_limit if requested and requested.cpu_time_limit is not None else self.settings.DEFAULT_CPU_TIME_LIMIT_SECONDS,
            self.settings.MAX_CPU_TIME_LIMIT_SECONDS,
        )
        wall = min(
            requested.wall_time_limit if requested and requested.wall_time_limit is not None else self.settings.DEFAULT_WALL_TIME_LIMIT_SECONDS,
            self.settings.MAX_WALL_TIME_LIMIT_SECONDS,
        )
        wall = max(wall, cpu)
        memory_kb = min(
            requested.memory_limit_kb if requested and requested.memory_limit_kb is not None else self.settings.DEFAULT_MEMORY_LIMIT_KB,
            self.settings.MAX_MEMORY_LIMIT_KB,
        )
        stack_kb = min(
            requested.stack_limit_kb if requested and requested.stack_limit_kb is not None else self.settings.DEFAULT_STACK_LIMIT_KB,
            memory_kb,
        )
        max_output = min(
            requested.max_output_size_bytes if requested and requested.max_output_size_bytes is not None else self.settings.DEFAULT_MAX_OUTPUT_SIZE_BYTES,
            self.settings.MAX_OUTPUT_SIZE_BYTES,
        )
        return cpu, wall, memory_kb, stack_kb, max_output

    def validate_payload_sizes(self, source_code: str, stdin: str = "") -> None:
        if len(source_code.encode("utf-8", errors="replace")) > self.settings.MAX_SOURCE_CODE_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail={
                    "error": "source_too_large",
                    "message": f"Source code exceeds maximum allowed size of {self.settings.MAX_SOURCE_CODE_BYTES} bytes.",
                },
            )
        if len(stdin.encode("utf-8", errors="replace")) > self.settings.MAX_STDIN_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail={
                    "error": "stdin_too_large",
                    "message": f"Standard input exceeds maximum allowed size of {self.settings.MAX_STDIN_BYTES} bytes.",
                },
            )

    async def execute(
        self,
        request: ExecuteRequest,
        *,
        client_key: str,
        idempotency_key: Optional[str] = None,
    ) -> ExecutionResponse:
        self.validate_payload_sizes(request.source_code, request.stdin)
        lang_info = await self.languages.resolve_language(request.language)

        fingerprint = self.duplicates.build_fingerprint(
            lang_info.key,
            request.source_code,
            request.stdin,
            client_key,
            idempotency_key=idempotency_key,
        )
        is_dup, existing_token = await self.duplicates.check_and_reserve(
            fingerprint, is_idempotency_key=bool(idempotency_key)
        )
        if is_dup:
            if idempotency_key and existing_token:
                resp = await self.get_submission(existing_token, language_hint=lang_info.key)
                resp.deduplicated = True
                return resp
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "error": "duplicate_submission",
                    "message": "An identical execution request was just submitted. Please wait or poll the existing token.",
                    "details": {"existing_token": existing_token} if existing_token else None,
                },
            )

        acquired = await self.concurrency.acquire()
        if not acquired:
            await self.duplicates.release(fingerprint)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "error": "concurrency_limit_exceeded",
                    "message": "Compiler engine is currently at maximum execution capacity. Please retry shortly.",
                },
            )

        try:
            cpu, wall, memory_kb, stack_kb, max_output = self.resolve_limits(request.limits)
            max_file_size_kb = max(64, (max_output + 1023) // 1024)

            payload = Judge0SubmissionPayload(
                source_code=request.source_code,
                language_id=lang_info.judge0_id,
                stdin=request.stdin,
                expected_output=request.expected_output,
                cpu_time_limit=cpu,
                wall_time_limit=wall,
                memory_limit_kb=memory_kb,
                stack_limit_kb=stack_kb,
                max_processes_and_threads=self.settings.MAX_PROCESSES_AND_THREADS,
                max_file_size_kb=max_file_size_kb,
            )

            token = await self.judge0.create_submission(payload)
            await self.duplicates.complete(fingerprint, token)

            if not request.wait:
                return ExecutionResponse(
                    token=token,
                    language=lang_info.key,
                    language_id=lang_info.judge0_id,
                    language_name=lang_info.judge0_name,
                    status=ExecutionStatus.QUEUED,
                    status_description="In Queue",
                    is_finished=False,
                    is_success=False,
                    judge0_status=Judge0StatusInfo(id=1, description="In Queue"),
                    poll_url=f"/api/compiler/submission/{token}",
                )

            raw = await self.judge0.poll_submission(token, max_wait_seconds=request.max_wait_seconds)
            return self._build_response(
                raw,
                language_key=lang_info.key,
                language_name=lang_info.judge0_name,
                max_output_bytes=max_output,
            )
        except Exception:
            await self.duplicates.release(fingerprint)
            raise
        finally:
            await self.concurrency.release()

    async def execute_internal(
        self,
        *,
        language_key: str,
        language_id: int,
        language_name: str,
        source_code: str,
        stdin: str = "",
        limits: Optional[ExecutionLimits] = None,
        max_wait_seconds: Optional[float] = None,
    ) -> ExecutionResponse:
        """Internal execution helper used by ProblemRunner (bypasses duplicate guard)."""
        self.validate_payload_sizes(source_code, stdin)
        acquired = await self.concurrency.acquire()
        if not acquired:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "error": "concurrency_limit_exceeded",
                    "message": "Compiler engine is currently at maximum execution capacity. Please retry shortly.",
                },
            )
        try:
            cpu, wall, memory_kb, stack_kb, max_output = self.resolve_limits(limits)
            max_file_size_kb = max(64, (max_output + 1023) // 1024)
            payload = Judge0SubmissionPayload(
                source_code=source_code,
                language_id=language_id,
                stdin=stdin,
                cpu_time_limit=cpu,
                wall_time_limit=wall,
                memory_limit_kb=memory_kb,
                stack_limit_kb=stack_kb,
                max_processes_and_threads=self.settings.MAX_PROCESSES_AND_THREADS,
                max_file_size_kb=max_file_size_kb,
            )
            token = await self.judge0.create_submission(payload)
            raw = await self.judge0.poll_submission(token, max_wait_seconds=max_wait_seconds)
            return self._build_response(
                raw,
                language_key=language_key,
                language_name=language_name,
                max_output_bytes=max_output,
            )
        finally:
            await self.concurrency.release()

    async def get_submission(
        self,
        token: str,
        *,
        language_hint: Optional[str] = None,
    ) -> ExecutionResponse:
        raw = await self.judge0.get_submission(token)
        lang_id = _parse_int(raw.get("language_id")) or 0
        lang_key = language_hint or self.languages.lookup_key_by_judge0_id(lang_id) or "unknown"
        return self._build_response(
            raw,
            language_key=lang_key,
            language_name=None,
            max_output_bytes=self.settings.MAX_OUTPUT_SIZE_BYTES,
        )

    def _build_response(
        self,
        raw: dict[str, object],
        *,
        language_key: str,
        language_name: Optional[str],
        max_output_bytes: int,
    ) -> ExecutionResponse:
        status_raw = raw.get("status") if isinstance(raw.get("status"), dict) else {}
        status_id = _parse_int(status_raw.get("id")) or 13
        status_desc = str(status_raw.get("description") or "Unknown")

        stdout, out_trunc = _truncate_text(raw.get("stdout") if isinstance(raw.get("stdout"), str) else None, max_output_bytes)
        stderr, err_trunc = _truncate_text(raw.get("stderr") if isinstance(raw.get("stderr"), str) else None, max_output_bytes)
        compile_out, cmp_trunc = _truncate_text(raw.get("compile_output") if isinstance(raw.get("compile_output"), str) else None, max_output_bytes)
        message = raw.get("message") if isinstance(raw.get("message"), str) else None

        classified = classify_execution_status(
            status_id,
            language_key if language_key != "unknown" else None,
            compile_out,
            stderr,
            message,
        )
        is_finished = status_id >= 3
        is_success = classified == ExecutionStatus.ACCEPTED
        diagnostics = (
            extract_diagnostics(
                language_key if language_key != "unknown" else None,
                compile_out,
                stderr,
                message,
            )
            if is_finished and not is_success and classified != ExecutionStatus.WRONG_ANSWER
            else []
        )

        token = str(raw.get("token") or "")
        return ExecutionResponse(
            token=token,
            language=language_key,
            language_id=_parse_int(raw.get("language_id")) or 0,
            language_name=language_name,
            status=classified,
            status_description=status_desc,
            is_finished=is_finished,
            is_success=is_success,
            judge0_status=Judge0StatusInfo(id=status_id, description=status_desc),
            stdout=stdout,
            stderr=stderr,
            compile_output=compile_out,
            message=message,
            exit_code=_parse_int(raw.get("exit_code")),
            exit_signal=_parse_int(raw.get("exit_signal")),
            time_seconds=_parse_float(raw.get("time")),
            memory_kb=_parse_int(raw.get("memory")),
            output_truncated=(out_trunc or err_trunc or cmp_trunc),
            diagnostics=diagnostics,
            poll_url=f"/api/compiler/submission/{token}",
        )
