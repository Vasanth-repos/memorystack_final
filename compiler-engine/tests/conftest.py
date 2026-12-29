"""Shared test fixtures using httpx.MockTransport for isolated unit tests."""

from __future__ import annotations

import base64
import json
from typing import Any, Callable, Optional

import httpx
import pytest

from app.core.config import Settings
from app.main import create_app
from app.services.judge0_service import Judge0Service

SAMPLE_JUDGE0_LANGUAGES: list[dict[str, Any]] = [
    {"id": 1001, "name": "C (GCC 9.2.0)"},
    {"id": 1002, "name": "C (GCC 14.1.0)"},
    {"id": 1003, "name": "C++ (GCC 9.2.0)"},
    {"id": 1004, "name": "C++ (GCC 14.1.0)"},
    {"id": 1005, "name": "C# (Mono 6.6.0.161)"},
    {"id": 1006, "name": "Go (1.22.0)"},
    {"id": 1007, "name": "Groovy (3.0.3)"},
    {"id": 1008, "name": "Java (OpenJDK 17.0.6)"},
    {"id": 1009, "name": "JavaScript (Node.js 20.11.1)"},
    {"id": 1010, "name": "PHP (8.2.15)"},
    {"id": 1011, "name": "Python (2.7.17)"},
    {"id": 1012, "name": "Python (3.11.2)"},
    {"id": 1013, "name": "Ruby (3.2.2)"},
    {"id": 1014, "name": "Clojure (1.10.1)"},
]


def b64(text: str | None) -> str | None:
    if text is None:
        return None
    return base64.b64encode(text.encode("utf-8")).decode("ascii")


def make_settings(**overrides: Any) -> Settings:
    defaults: dict[str, Any] = {
        "JUDGE0_BASE_URL": "http://mock-judge0.local:2358",
        "JUDGE0_POLL_INTERVAL_SECONDS": 0.06,
        "JUDGE0_POLL_MAX_INTERVAL_SECONDS": 0.11,
        "JUDGE0_MAX_WAIT_SECONDS": 2.0,
        "JUDGE0_MAX_RETRIES": 0,
        "DUPLICATE_SUBMISSION_WINDOW_SECONDS": 2.0,
        "RATE_LIMIT_REQUESTS_PER_MINUTE": 100,
        "MAX_CONCURRENT_EXECUTIONS": 5,
    }
    defaults.update(overrides)
    return Settings(**defaults)


class FakeJudge0Router:
    """Configurable MockTransport handler simulating Judge0 HTTP wire contract."""

    def __init__(self, languages: Optional[list[dict[str, Any]]] = None) -> None:
        self.languages = languages if languages is not None else list(SAMPLE_JUDGE0_LANGUAGES)
        self.submissions: dict[str, dict[str, Any]] = {}
        self.requests: list[httpx.Request] = []
        self._counter = 0
        self.submit_handler: Optional[Callable[[dict[str, Any], str], dict[str, Any]]] = None
        self.about_status: int = 200
        self.languages_status: int = 200
        self.submit_status: int = 201
        self.poll_sequence: dict[str, list[dict[str, Any]]] = {}

    def queue_submission_result(
        self,
        *,
        token: str,
        status_id: int = 3,
        status_description: str = "Accepted",
        stdout: Optional[str] = "",
        stderr: Optional[str] = None,
        compile_output: Optional[str] = None,
        message: Optional[str] = None,
        time_val: str = "0.012",
        memory_val: int = 4096,
        exit_code: int = 0,
        exit_signal: Optional[int] = None,
        language_id: int = 1012,
    ) -> None:
        self.submissions[token] = {
            "token": token,
            "language_id": language_id,
            "status": {"id": status_id, "description": status_description},
            "stdout": b64(stdout),
            "stderr": b64(stderr),
            "compile_output": b64(compile_output),
            "message": b64(message),
            "time": time_val,
            "memory": memory_val,
            "exit_code": exit_code,
            "exit_signal": exit_signal,
        }

    def handle(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        path = request.url.path

        if request.method == "GET" and path == "/about":
            if self.about_status != 200:
                return httpx.Response(self.about_status, json={"error": "down"})
            return httpx.Response(200, json={"version": "1.13.1"})

        if request.method == "GET" and path == "/languages":
            if self.languages_status != 200:
                return httpx.Response(self.languages_status, json={"error": "languages unavailable"})
            return httpx.Response(200, json=self.languages)

        if request.method == "POST" and path == "/submissions":
            if self.submit_status not in (200, 201):
                return httpx.Response(self.submit_status, json={"error": "rejected"})
            body = json.loads(request.content.decode("utf-8"))
            self._counter += 1
            token = f"tok-{self._counter:08d}"
            if self.submit_handler is not None:
                result = self.submit_handler(body, token)
                self.submissions[token] = result
            elif token not in self.submissions:
                self.queue_submission_result(
                    token=token,
                    stdout="Hello, World!\n",
                    language_id=body.get("language_id", 1012),
                )
            return httpx.Response(201, json={"token": token})

        if request.method == "GET" and path.startswith("/submissions/"):
            token = path.split("/submissions/", 1)[1]
            seq = self.poll_sequence.get(token)
            if seq:
                item = seq.pop(0)
                return httpx.Response(200, json=item)
            sub = self.submissions.get(token)
            if sub is None:
                return httpx.Response(404, json={"error": "not found"})
            return httpx.Response(200, json=sub)

        return httpx.Response(404, json={"error": f"Unhandled mock path {path}"})


@pytest.fixture
def fake_judge0() -> FakeJudge0Router:
    return FakeJudge0Router()


@pytest.fixture
def app_factory(fake_judge0: FakeJudge0Router):
    def _build(**settings_overrides: Any):
        settings = make_settings(**settings_overrides)
        client = httpx.AsyncClient(
            base_url=settings.JUDGE0_BASE_URL,
            transport=httpx.MockTransport(fake_judge0.handle),
        )
        j0 = Judge0Service(settings, client=client)
        return create_app(settings=settings, judge0_service=j0)

    return _build
