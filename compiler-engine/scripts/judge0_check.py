"""Quick diagnostic script to verify Judge0 connectivity and dynamic language resolution."""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.core.config import get_settings
from app.services.judge0_service import Judge0Service
from app.services.language_service import LanguageService


async def main() -> int:
    settings = get_settings()
    judge0 = Judge0Service(settings)
    lang_svc = LanguageService(settings, judge0)
    try:
        print(f"Checking Judge0 at: {settings.JUDGE0_BASE_URL}")
        reachable, version, latency_ms, err = await judge0.health_check()
        print(f"Reachable: {reachable} | Version: {version} | Latency: {latency_ms} ms")
        if err:
            print(f"Error: {err}")
            return 1

        resp = await lang_svc.get_languages_response(force_refresh=True)
        print(f"Judge0 total languages: {resp.judge0_total_languages}")
        print(f"Resolved required languages: {resp.count}/8")
        for lang in resp.languages:
            print(f"  - {lang.key:10s} -> id={lang.judge0_id:<4d} | {lang.judge0_name} ({lang.resolution_source})")
        if resp.missing_languages:
            print(f"MISSING languages: {resp.missing_languages}")
            return 2
        return 0
    finally:
        await judge0.close()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
