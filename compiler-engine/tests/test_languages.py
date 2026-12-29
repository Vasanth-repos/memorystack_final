"""Unit tests for dynamic language resolution (no hardcoded Judge0 IDs)."""

from __future__ import annotations

import httpx
import pytest

from app.services.judge0_service import Judge0Service
from app.services.language_service import (
    LanguageService,
    UnsupportedLanguageError,
    get_required_language_keys,
    normalize_language_key,
)
from tests.conftest import FakeJudge0Router, make_settings


async def test_resolves_all_8_required_languages_dynamically(fake_judge0: FakeJudge0Router) -> None:
    settings = make_settings()
    client = httpx.AsyncClient(
        base_url=settings.JUDGE0_BASE_URL,
        transport=httpx.MockTransport(fake_judge0.handle),
    )
    svc = LanguageService(settings, Judge0Service(settings, client=client))
    resp = await svc.get_languages_response()

    assert resp.count == 8
    assert resp.missing_languages == []
    by_key = {item.key: item for item in resp.languages}
    assert set(by_key.keys()) == set(get_required_language_keys())

    # Must pick latest GCC versions & never confuse C/C++/C#, Java/JS, Python2/Python3, Go/Groovy
    assert by_key["c"].judge0_id == 1002
    assert by_key["cpp"].judge0_id == 1004
    assert by_key["go"].judge0_id == 1006
    assert by_key["java"].judge0_id == 1008
    assert by_key["javascript"].judge0_id == 1009
    assert by_key["php"].judge0_id == 1010
    assert by_key["python3"].judge0_id == 1012
    assert by_key["ruby"].judge0_id == 1013
    await client.aclose()


async def test_language_caching_avoids_repeated_fetches(fake_judge0: FakeJudge0Router) -> None:
    settings = make_settings(LANGUAGE_CACHE_TTL_SECONDS=60)
    client = httpx.AsyncClient(
        base_url=settings.JUDGE0_BASE_URL,
        transport=httpx.MockTransport(fake_judge0.handle),
    )
    svc = LanguageService(settings, Judge0Service(settings, client=client))
    first = await svc.get_languages_response()
    second = await svc.get_languages_response()
    third = await svc.get_languages_response(force_refresh=True)

    assert first.cached is False
    assert second.cached is True
    assert third.cached is False
    lang_fetches = [r for r in fake_judge0.requests if r.url.path == "/languages"]
    assert len(lang_fetches) == 2
    await client.aclose()


async def test_aliases_resolve_correctly(fake_judge0: FakeJudge0Router) -> None:
    assert normalize_language_key("c++") == "cpp"
    assert normalize_language_key("python") == "python3"
    assert normalize_language_key("Node.js") == "javascript"
    assert normalize_language_key("golang") == "go"
    assert normalize_language_key("rb") == "ruby"
    assert normalize_language_key("unknown_lang") is None


async def test_reports_missing_languages_and_rejects_unsupported() -> None:
    router = FakeJudge0Router(languages=[{"id": 999, "name": "Python (3.12.0)"}])
    settings = make_settings()
    client = httpx.AsyncClient(
        base_url=settings.JUDGE0_BASE_URL,
        transport=httpx.MockTransport(router.handle),
    )
    svc = LanguageService(settings, Judge0Service(settings, client=client))
    resp = await svc.get_languages_response()
    assert resp.count == 1
    assert "go" in resp.missing_languages
    assert "cpp" in resp.missing_languages

    with pytest.raises(UnsupportedLanguageError):
        await svc.resolve_language("rust")
    with pytest.raises(UnsupportedLanguageError):
        await svc.resolve_language("go")
    await client.aclose()


async def test_env_override_validated_against_judge0(fake_judge0: FakeJudge0Router) -> None:
    settings = make_settings(JUDGE0_LANG_OVERRIDE_CPP=1003, JUDGE0_LANG_OVERRIDE_GO=99999)
    client = httpx.AsyncClient(
        base_url=settings.JUDGE0_BASE_URL,
        transport=httpx.MockTransport(fake_judge0.handle),
    )
    svc = LanguageService(settings, Judge0Service(settings, client=client))
    resp = await svc.get_languages_response()
    by_key = {item.key: item for item in resp.languages}
    assert by_key["cpp"].judge0_id == 1003
    assert by_key["cpp"].resolution_source == "env_override"
    assert "go" in resp.missing_languages
    await client.aclose()
