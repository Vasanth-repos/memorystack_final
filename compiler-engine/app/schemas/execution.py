"""Schemas for compiler execution, submission polling, languages, and health."""

from __future__ import annotations

from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ExecutionStatus(str, Enum):
    QUEUED = "queued"
    PROCESSING = "processing"
    ACCEPTED = "accepted"
    WRONG_ANSWER = "wrong_answer"
    COMPILATION_ERROR = "compilation_error"
    COMPILATION_TIME_LIMIT_EXCEEDED = "compilation_time_limit_exceeded"
    SYNTAX_ERROR = "syntax_error"
    RUNTIME_ERROR = "runtime_error"
    SEGMENTATION_FAULT = "segmentation_fault"
    TIME_LIMIT_EXCEEDED = "time_limit_exceeded"
    MEMORY_LIMIT_EXCEEDED = "memory_limit_exceeded"
    OUTPUT_LIMIT_EXCEEDED = "output_limit_exceeded"
    INTERNAL_ERROR = "internal_error"


class DiagnosticItem(BaseModel):
    severity: str = Field(default="error", description="error, fatal error, warning, or note")
    message: str
    file: Optional[str] = None
    line: Optional[int] = None
    column: Optional[int] = None


class ExecutionLimits(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cpu_time_limit: Optional[float] = Field(default=None, gt=0, le=30, description="CPU time limit in seconds")
    wall_time_limit: Optional[float] = Field(default=None, gt=0, le=45, description="Wall time limit in seconds")
    memory_limit_kb: Optional[int] = Field(default=None, ge=2048, le=2048000, description="Memory limit in KB")
    stack_limit_kb: Optional[int] = Field(default=None, ge=1024, le=512000, description="Stack limit in KB")
    max_output_size_bytes: Optional[int] = Field(default=None, ge=1024, le=2097152, description="Max stdout/stderr bytes")


class ExecuteRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str = Field(
        ...,
        min_length=1,
        max_length=64,
        description="Canonical language key (cpp, java, python3, php, ruby, javascript, c, go) or alias",
    )
    source_code: str = Field(..., min_length=1, description="Complete program source code")
    stdin: str = Field(default="", description="Standard input passed to the program")
    expected_output: Optional[str] = Field(default=None, description="Optional expected stdout for comparison")
    wait: bool = Field(
        default=True,
        description="If true, polls Judge0 up to max_wait_seconds before returning. If false, returns 202 immediately with token.",
    )
    max_wait_seconds: Optional[float] = Field(
        default=None,
        gt=0,
        le=120,
        description="Optional bounded wait time in seconds (clamped by server ceiling)",
    )
    limits: Optional[ExecutionLimits] = None

    @field_validator("language")
    @classmethod
    def validate_language(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("language must not be empty")
        return cleaned

    @field_validator("source_code")
    @classmethod
    def validate_source_code(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("source_code must not be empty or whitespace-only")
        return value


class Judge0StatusInfo(BaseModel):
    id: int
    description: str


class ExecutionResponse(BaseModel):
    token: str
    language: str
    language_id: int
    language_name: Optional[str] = None
    status: ExecutionStatus
    status_description: str
    is_finished: bool
    is_success: bool
    judge0_status: Optional[Judge0StatusInfo] = None
    stdout: Optional[str] = None
    stderr: Optional[str] = None
    compile_output: Optional[str] = None
    message: Optional[str] = None
    exit_code: Optional[int] = None
    exit_signal: Optional[int] = None
    time_seconds: Optional[float] = None
    memory_kb: Optional[int] = None
    output_truncated: bool = False
    diagnostics: list[DiagnosticItem] = Field(default_factory=list)
    poll_url: str
    deduplicated: bool = False


class LanguageInfo(BaseModel):
    key: str = Field(..., description="Canonical language identifier")
    display_name: str
    judge0_id: int
    judge0_name: str
    aliases: list[str] = Field(default_factory=list)
    source_filename: str
    monaco_language: str
    is_compiled: bool
    supports_function_harness: bool = True
    resolution_source: str = Field(default="dynamic", description="dynamic or env_override")


class LanguagesResponse(BaseModel):
    count: int
    languages: list[LanguageInfo]
    missing_languages: list[str] = Field(default_factory=list)
    judge0_total_languages: int
    cached: bool = False
    fetched_at: Optional[str] = None


class HealthResponse(BaseModel):
    status: str = Field(..., description="healthy, degraded, or unhealthy")
    service: str
    version: str
    judge0_reachable: bool
    judge0_url: str
    judge0_is_public: bool
    judge0_version: Optional[str] = None
    judge0_latency_ms: Optional[float] = None
    resolved_languages_count: int = 0
    required_languages_count: int = 8
    missing_languages: list[str] = Field(default_factory=list)
    active_executions: int = 0
    max_concurrent_executions: int = 0
    details: dict[str, Any] = Field(default_factory=dict)


class ErrorResponse(BaseModel):
    error: str
    message: str
    details: Optional[dict[str, Any]] = None
