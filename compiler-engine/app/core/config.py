"""Environment-driven application settings using Pydantic Settings."""

from __future__ import annotations

from functools import lru_cache
from typing import Optional

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration loaded from environment variables or .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
    )

    # Server
    APP_NAME: str = "Memory Stack Compiler Engine"
    APP_ENV: str = "development"
    APP_HOST: str = "0.0.0.0"
    APP_PORT: int = 8000
    LOG_LEVEL: str = "INFO"
    CORS_ORIGINS: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:3000",
            "http://localhost:5173",
            "http://127.0.0.1:3000",
            "http://127.0.0.1:5173",
        ]
    )

    # Optional inbound API key for protecting compiler endpoints
    COMPILER_API_KEY: str = ""

    # Judge0 upstream
    JUDGE0_BASE_URL: str = "https://ce.judge0.com"
    JUDGE0_API_KEY: str = ""
    JUDGE0_API_HOST: str = ""
    JUDGE0_AUTH_TOKEN: str = ""
    JUDGE0_AUTH_TOKEN_HEADER: str = "X-Auth-Token"

    # HTTP & Polling
    JUDGE0_HTTP_TIMEOUT_SECONDS: float = Field(default=15.0, gt=0, le=120)
    JUDGE0_POLL_INTERVAL_SECONDS: float = Field(default=0.5, gt=0.05, le=10)
    JUDGE0_POLL_MAX_INTERVAL_SECONDS: float = Field(default=2.0, gt=0.1, le=15)
    JUDGE0_MAX_WAIT_SECONDS: float = Field(default=20.0, gt=0, le=120)
    JUDGE0_MAX_RETRIES: int = Field(default=2, ge=0, le=5)
    JUDGE0_RETRY_BACKOFF_SECONDS: float = Field(default=0.4, ge=0.05, le=5)

    # Language caching & optional explicit overrides (empty = always resolve dynamically)
    LANGUAGE_CACHE_TTL_SECONDS: int = Field(default=300, ge=0, le=86400)
    JUDGE0_LANG_OVERRIDE_CPP: Optional[int] = None
    JUDGE0_LANG_OVERRIDE_JAVA: Optional[int] = None
    JUDGE0_LANG_OVERRIDE_PYTHON3: Optional[int] = None
    JUDGE0_LANG_OVERRIDE_PHP: Optional[int] = None
    JUDGE0_LANG_OVERRIDE_RUBY: Optional[int] = None
    JUDGE0_LANG_OVERRIDE_JAVASCRIPT: Optional[int] = None
    JUDGE0_LANG_OVERRIDE_C: Optional[int] = None
    JUDGE0_LANG_OVERRIDE_GO: Optional[int] = None

    # Execution limits (defaults and hard upper bounds)
    DEFAULT_CPU_TIME_LIMIT_SECONDS: float = Field(default=2.0, gt=0, le=15)
    MAX_CPU_TIME_LIMIT_SECONDS: float = Field(default=10.0, gt=0, le=20)
    DEFAULT_WALL_TIME_LIMIT_SECONDS: float = Field(default=5.0, gt=0, le=25)
    MAX_WALL_TIME_LIMIT_SECONDS: float = Field(default=15.0, gt=0, le=30)
    DEFAULT_MEMORY_LIMIT_KB: int = Field(default=128000, ge=2048, le=1024000)
    MAX_MEMORY_LIMIT_KB: int = Field(default=512000, ge=2048, le=2048000)
    DEFAULT_STACK_LIMIT_KB: int = Field(default=64000, ge=1024, le=512000)
    MAX_PROCESSES_AND_THREADS: int = Field(default=60, ge=1, le=256)
    DEFAULT_MAX_OUTPUT_SIZE_BYTES: int = Field(default=65536, ge=1024, le=1048576)
    MAX_OUTPUT_SIZE_BYTES: int = Field(default=262144, ge=1024, le=2097152)
    MAX_SOURCE_CODE_BYTES: int = Field(default=102400, ge=1024, le=1048576)
    MAX_STDIN_BYTES: int = Field(default=65536, ge=1024, le=1048576)
    MAX_TEST_CASES: int = Field(default=50, ge=1, le=200)

    # Security & reliability
    MAX_REQUEST_SIZE_BYTES: int = Field(default=524288, ge=4096, le=5242880)
    RATE_LIMIT_REQUESTS_PER_MINUTE: int = Field(default=60, ge=1, le=10000)
    MAX_CONCURRENT_EXECUTIONS: int = Field(default=10, ge=1, le=200)
    CONCURRENCY_WAIT_TIMEOUT_SECONDS: float = Field(default=5.0, gt=0, le=60)
    DUPLICATE_SUBMISSION_WINDOW_SECONDS: float = Field(default=3.0, ge=0, le=60)

    @field_validator("JUDGE0_BASE_URL")
    @classmethod
    def normalize_judge0_url(cls, value: str) -> str:
        cleaned = value.strip().rstrip("/")
        if not (cleaned.startswith("http://") or cleaned.startswith("https://")):
            raise ValueError("JUDGE0_BASE_URL must start with http:// or https://")
        return cleaned

    @field_validator(
        "JUDGE0_LANG_OVERRIDE_CPP",
        "JUDGE0_LANG_OVERRIDE_JAVA",
        "JUDGE0_LANG_OVERRIDE_PYTHON3",
        "JUDGE0_LANG_OVERRIDE_PHP",
        "JUDGE0_LANG_OVERRIDE_RUBY",
        "JUDGE0_LANG_OVERRIDE_JAVASCRIPT",
        "JUDGE0_LANG_OVERRIDE_C",
        "JUDGE0_LANG_OVERRIDE_GO",
        mode="before",
    )
    @classmethod
    def empty_str_to_none(cls, value: object) -> object:
        if value == "" or value is None:
            return None
        return value

    def get_language_override(self, canonical_key: str) -> Optional[int]:
        mapping = {
            "cpp": self.JUDGE0_LANG_OVERRIDE_CPP,
            "java": self.JUDGE0_LANG_OVERRIDE_JAVA,
            "python3": self.JUDGE0_LANG_OVERRIDE_PYTHON3,
            "php": self.JUDGE0_LANG_OVERRIDE_PHP,
            "ruby": self.JUDGE0_LANG_OVERRIDE_RUBY,
            "javascript": self.JUDGE0_LANG_OVERRIDE_JAVASCRIPT,
            "c": self.JUDGE0_LANG_OVERRIDE_C,
            "go": self.JUDGE0_LANG_OVERRIDE_GO,
        }
        return mapping.get(canonical_key)

    def build_judge0_headers(self) -> dict[str, str]:
        """Build upstream auth headers without ever exposing them to callers."""
        headers: dict[str, str] = {"Accept": "application/json"}
        if self.JUDGE0_API_KEY:
            if self.JUDGE0_API_HOST:
                headers["X-RapidAPI-Key"] = self.JUDGE0_API_KEY
                headers["X-RapidAPI-Host"] = self.JUDGE0_API_HOST
            else:
                headers["X-Auth-Token"] = self.JUDGE0_API_KEY
        if self.JUDGE0_AUTH_TOKEN:
            headers[self.JUDGE0_AUTH_TOKEN_HEADER] = self.JUDGE0_AUTH_TOKEN
        return headers

    def is_public_judge0(self) -> bool:
        return "ce.judge0.com" in self.JUDGE0_BASE_URL.lower()


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
