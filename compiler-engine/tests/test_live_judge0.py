"""Live Judge0 integration tests across ALL 8 mandatory languages.

Skipped automatically unless RUN_LIVE_TESTS=1 is set in the environment:
    RUN_LIVE_TESTS=1 pytest -m live
"""

from __future__ import annotations

import os

import httpx
import pytest

from app.core.config import Settings
from app.main import create_app
from scripts.verify_live import SAMPLES

pytestmark = [
    pytest.mark.live,
    pytest.mark.skipif(
        os.getenv("RUN_LIVE_TESTS") != "1",
        reason="Set RUN_LIVE_TESTS=1 to run real executions against Judge0.",
    ),
]


@pytest.fixture
def live_app():
    return create_app(settings=Settings())


@pytest.mark.parametrize("language", list(SAMPLES.keys()))
async def test_live_all_scenarios_for_language(live_app, language: str) -> None:
    code = SAMPLES[language]
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=live_app),
        base_url="http://live-test",
        timeout=45.0,
    ) as client:
        # 1. Hello World
        r = await client.post("/api/compiler/execute", json={"language": language, "source_code": code["hello"]})
        assert r.status_code == 200
        assert r.json()["status"] == "accepted"
        assert (r.json()["stdout"] or "").strip() == "Hello, World!"

        # 2. Integer addition
        r = await client.post(
            "/api/compiler/execute",
            json={"language": language, "source_code": code["add"], "stdin": "19 23\n"},
        )
        assert r.status_code == 200
        assert (r.json()["stdout"] or "").strip() == "42"

        # 3. Syntax / compilation error
        r = await client.post("/api/compiler/execute", json={"language": language, "source_code": code["syntax"]})
        assert r.status_code == 200
        assert r.json()["status"] in ("compilation_error", "syntax_error")

        # 4. Runtime error
        r = await client.post("/api/compiler/execute", json={"language": language, "source_code": code["runtime"]})
        assert r.status_code == 200
        assert r.json()["status"] in ("runtime_error", "segmentation_fault")

        # 5. Infinite loop timeout
        r = await client.post(
            "/api/compiler/execute",
            json={
                "language": language,
                "source_code": code["infinite"],
                "limits": {"cpu_time_limit": 1.0, "wall_time_limit": 2.0},
            },
        )
        assert r.status_code == 200
        assert r.json()["status"] == "time_limit_exceeded"

        # 6. Function-based harness
        r = await client.post(
            "/api/compiler/run-tests",
            json={
                "language": language,
                "source_code": code["fn_add"],
                "problem": {
                    "execution_mode": "function",
                    "function_name": "addNumbers",
                    "class_name": "Solution",
                    "parameters": [{"name": "a", "type": "int"}, {"name": "b", "type": "int"}],
                    "return_type": "int",
                },
                "test_cases": [
                    {"id": "f1", "inputs": [2, 3], "expected_output": 5},
                    {"id": "f2", "inputs": [-5, 12], "expected_output": 7, "is_hidden": True},
                ],
            },
        )
        assert r.status_code == 200
        assert r.json()["all_passed"] is True
        assert r.json()["passed_count"] == 2
