"""API contract, error handling, async polling, and security tests."""

from __future__ import annotations

import httpx

from tests.conftest import FakeJudge0Router, b64


async def test_health_endpoint_healthy(app_factory) -> None:
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/compiler/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "healthy"
    assert data["judge0_reachable"] is True
    assert data["resolved_languages_count"] == 8
    assert resp.headers["x-content-type-options"] == "nosniff"
    assert resp.headers["x-frame-options"] == "DENY"


async def test_health_endpoint_unhealthy_when_judge0_down(app_factory, fake_judge0: FakeJudge0Router) -> None:
    fake_judge0.about_status = 503
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/compiler/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "unhealthy"
    assert data["judge0_reachable"] is False


async def test_execute_sync_and_async_polling(app_factory, fake_judge0: FakeJudge0Router) -> None:
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        # Async submission returns 202
        async_resp = await client.post(
            "/api/compiler/execute",
            json={"language": "python3", "source_code": "print('hi')", "wait": False},
        )
        assert async_resp.status_code == 202
        token = async_resp.json()["token"]
        assert async_resp.json()["is_finished"] is False

        # Poll returns finished result
        poll_resp = await client.get(f"/api/compiler/submission/{token}")
        assert poll_resp.status_code == 200
        assert poll_resp.json()["status"] == "accepted"
        assert poll_resp.json()["is_success"] is True
        assert poll_resp.json()["stdout"] == "Hello, World!\n"


async def test_execute_validation_empty_code_and_invalid_language(app_factory) -> None:
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        r_empty = await client.post("/api/compiler/execute", json={"language": "python3", "source_code": "   "})
        assert r_empty.status_code == 422

        r_bad_lang = await client.post("/api/compiler/execute", json={"language": "brainfuck", "source_code": "+++"})
        assert r_bad_lang.status_code == 400
        assert r_bad_lang.json()["error"] == "unsupported_language"


async def test_duplicate_submission_and_idempotency_key(app_factory) -> None:
    app = app_factory(DUPLICATE_SUBMISSION_WINDOW_SECONDS=10.0)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        payload = {"language": "python3", "source_code": "print(123)"}
        r1 = await client.post("/api/compiler/execute", json=payload)
        assert r1.status_code == 200
        r2 = await client.post("/api/compiler/execute", json=payload)
        assert r2.status_code == 409

        # With Idempotency-Key, second request safely returns existing submission
        r3 = await client.post(
            "/api/compiler/execute",
            json={"language": "python3", "source_code": "print(456)"},
            headers={"Idempotency-Key": "req-abc-123"},
        )
        r4 = await client.post(
            "/api/compiler/execute",
            json={"language": "python3", "source_code": "print(456)"},
            headers={"Idempotency-Key": "req-abc-123"},
        )
        assert r3.status_code == 200
        assert r4.status_code == 200
        assert r3.json()["token"] == r4.json()["token"]
        assert r4.json()["deduplicated"] is True


async def test_inbound_api_key_and_rate_limit_and_payload_limit(app_factory) -> None:
    app = app_factory(
        COMPILER_API_KEY="top-secret-key",
        RATE_LIMIT_REQUESTS_PER_MINUTE=1,
        MAX_REQUEST_SIZE_BYTES=4096,
    )
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        # Missing API key -> 401
        r_unauth = await client.get("/api/compiler/languages")
        assert r_unauth.status_code == 401

        # Valid key -> 200
        r_ok = await client.get("/api/compiler/languages", headers={"X-API-Key": "top-secret-key"})
        assert r_ok.status_code == 200

        # First execute passes rate limit, second hits 429
        r1 = await client.post(
            "/api/compiler/execute",
            json={"language": "python3", "source_code": "print(1)"},
            headers={"X-API-Key": "top-secret-key"},
        )
        assert r1.status_code == 200
        r2 = await client.post(
            "/api/compiler/execute",
            json={"language": "python3", "source_code": "print(2)"},
            headers={"X-API-Key": "top-secret-key"},
        )
        assert r2.status_code == 429
        assert "retry-after" in r2.headers

        # Oversized payload -> 413
        r_big = await client.post(
            "/api/compiler/execute",
            json={"language": "python3", "source_code": "x" * 5000},
            headers={"X-API-Key": "top-secret-key"},
        )
        assert r_big.status_code == 413


async def test_invalid_and_missing_submission_tokens(app_factory) -> None:
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        r_bad = await client.get("/api/compiler/submission/bad!token")
        assert r_bad.status_code == 400
        r_missing = await client.get("/api/compiler/submission/nonexistent-token-12345")
        assert r_missing.status_code == 404


async def test_judge0_502_html_returns_clean_503_json(app_factory, fake_judge0: FakeJudge0Router) -> None:
    fake_judge0.submit_status = 502
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post("/api/compiler/execute", json={"language": "python3", "source_code": "print(1)"})
    assert resp.status_code == 503
    data = resp.json()
    assert data["error"] == "execution_service_unavailable"
    assert "<html>" not in data["message"].lower()


async def test_repeated_execution_after_failure_succeeds(app_factory, fake_judge0: FakeJudge0Router) -> None:
    calls = {"n": 0}

    def handler(body: dict, token: str) -> dict:
        calls["n"] += 1
        if calls["n"] == 1:
            return {
                "token": token,
                "language_id": body["language_id"],
                "status": {"id": 11, "description": "Runtime Error (NZEC)"},
                "stdout": None,
                "stderr": b64("ZeroDivisionError: division by zero"),
                "compile_output": None,
                "message": None,
                "time": "0.01",
                "memory": 2048,
                "exit_code": 1,
                "exit_signal": None,
            }
        return {
            "token": token,
            "language_id": body["language_id"],
            "status": {"id": 3, "description": "Accepted"},
            "stdout": b64("42\n"),
            "stderr": None,
            "compile_output": None,
            "message": None,
            "time": "0.01",
            "memory": 2048,
            "exit_code": 0,
            "exit_signal": None,
        }

    fake_judge0.submit_handler = handler
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        r_fail = await client.post("/api/compiler/execute", json={"language": "python3", "source_code": "1/0"})
        r_ok = await client.post("/api/compiler/execute", json={"language": "python3", "source_code": "print(42)"})
    assert r_fail.status_code == 200
    assert r_fail.json()["status"] == "runtime_error"
    assert r_ok.status_code == 200
    assert r_ok.json()["status"] == "accepted"
    assert r_ok.json()["stdout"] == "42\n"
