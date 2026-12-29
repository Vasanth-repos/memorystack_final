"""Reusable Python client for integrating the Compiler Engine into Memory Stack."""

from __future__ import annotations

from typing import Any, Optional

import httpx


class CompilerEngineClient:
    """Async REST client for the standalone Compiler Engine API."""

    def __init__(
        self,
        base_url: str = "http://localhost:8000",
        api_key: Optional[str] = None,
        timeout: float = 30.0,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.headers: dict[str, str] = {"Content-Type": "application/json"}
        if api_key:
            self.headers["X-API-Key"] = api_key
        self._client = httpx.AsyncClient(base_url=self.base_url, headers=self.headers, timeout=timeout)

    async def close(self) -> None:
        await self._client.aclose()

    async def __aenter__(self) -> "CompilerEngineClient":
        return self

    async def __aexit__(self, *_: object) -> None:
        await self.close()

    async def health(self) -> dict[str, Any]:
        resp = await self._client.get("/api/compiler/health")
        resp.raise_for_status()
        return resp.json()

    async def languages(self, refresh: bool = False) -> dict[str, Any]:
        resp = await self._client.get("/api/compiler/languages", params={"refresh": str(refresh).lower()})
        resp.raise_for_status()
        return resp.json()

    async def execute(
        self,
        language: str,
        source_code: str,
        stdin: str = "",
        *,
        expected_output: Optional[str] = None,
        wait: bool = True,
        limits: Optional[dict[str, Any]] = None,
        idempotency_key: Optional[str] = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "language": language,
            "source_code": source_code,
            "stdin": stdin,
            "wait": wait,
        }
        if expected_output is not None:
            body["expected_output"] = expected_output
        if limits is not None:
            body["limits"] = limits
        headers = {"Idempotency-Key": idempotency_key} if idempotency_key else None
        resp = await self._client.post("/api/compiler/execute", json=body, headers=headers)
        resp.raise_for_status()
        return resp.json()

    async def get_submission(self, token: str) -> dict[str, Any]:
        resp = await self._client.get(f"/api/compiler/submission/{token}")
        resp.raise_for_status()
        return resp.json()

    async def run_tests(
        self,
        language: str,
        source_code: str,
        problem: dict[str, Any],
        test_cases: list[dict[str, Any]],
        *,
        isolate_test_cases: bool = False,
        include_hidden_details: bool = False,
        limits: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "language": language,
            "source_code": source_code,
            "problem": problem,
            "test_cases": test_cases,
            "isolate_test_cases": isolate_test_cases,
            "include_hidden_details": include_hidden_details,
        }
        if limits is not None:
            body["limits"] = limits
        resp = await self._client.post("/api/compiler/run-tests", json=body)
        resp.raise_for_status()
        return resp.json()
