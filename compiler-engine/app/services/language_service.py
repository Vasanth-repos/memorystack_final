"""Dynamic language resolution backed by the live Judge0 /languages endpoint."""

from __future__ import annotations

import asyncio
import logging
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from app.core.config import Settings
from app.schemas.execution import LanguageInfo, LanguagesResponse
from app.services.judge0_service import Judge0Service

logger = logging.getLogger(__name__)


class UnsupportedLanguageError(Exception):
    """Raised when a caller requests a language that is unknown or unavailable."""

    def __init__(self, requested: str, available_keys: list[str]) -> None:
        self.requested = requested
        self.available_keys = available_keys
        super().__init__(
            f"Unsupported or unavailable language '{requested}'. "
            f"Supported languages: {', '.join(sorted(available_keys))}."
        )


@dataclass(frozen=True)
class LanguageSpec:
    key: str
    display_name: str
    aliases: tuple[str, ...]
    source_filename: str
    monaco_language: str
    is_compiled: bool
    match_patterns: tuple[re.Pattern[str], ...]
    exclude_patterns: tuple[re.Pattern[str], ...] = ()
    preferred_keywords: tuple[str, ...] = ()


# Exact 8 required languages. ZERO hardcoded Judge0 IDs.
LANGUAGE_SPECS: tuple[LanguageSpec, ...] = (
    LanguageSpec(
        key="cpp",
        display_name="C++",
        aliases=("c++", "cpp", "g++", "cxx", "cc"),
        source_filename="main.cpp",
        monaco_language="cpp",
        is_compiled=True,
        match_patterns=(re.compile(r"\bc\+\+(?!\w)", re.IGNORECASE),),
        exclude_patterns=(re.compile(r"\bc#\b", re.IGNORECASE),),
        preferred_keywords=("gcc",),
    ),
    LanguageSpec(
        key="java",
        display_name="Java",
        aliases=("java", "jdk", "openjdk"),
        source_filename="Main.java",
        monaco_language="java",
        is_compiled=True,
        match_patterns=(re.compile(r"^\s*java\s*\(", re.IGNORECASE), re.compile(r"^java\b", re.IGNORECASE)),
        exclude_patterns=(re.compile(r"javascript", re.IGNORECASE),),
        preferred_keywords=("jdk",),
    ),
    LanguageSpec(
        key="python3",
        display_name="Python 3",
        aliases=("python3", "python", "py", "py3"),
        source_filename="main.py",
        monaco_language="python",
        is_compiled=False,
        match_patterns=(re.compile(r"^\s*python\s*\(\s*3\.", re.IGNORECASE), re.compile(r"^\s*python\s*3\b", re.IGNORECASE)),
        exclude_patterns=(re.compile(r"python\s*\(\s*2\.", re.IGNORECASE),),
        preferred_keywords=("python",),
    ),
    LanguageSpec(
        key="php",
        display_name="PHP",
        aliases=("php", "php8", "php7"),
        source_filename="main.php",
        monaco_language="php",
        is_compiled=False,
        match_patterns=(re.compile(r"^\s*php\b", re.IGNORECASE),),
        preferred_keywords=("php",),
    ),
    LanguageSpec(
        key="ruby",
        display_name="Ruby",
        aliases=("ruby", "rb"),
        source_filename="main.rb",
        monaco_language="ruby",
        is_compiled=False,
        match_patterns=(re.compile(r"^\s*ruby\b", re.IGNORECASE),),
        preferred_keywords=("ruby",),
    ),
    LanguageSpec(
        key="javascript",
        display_name="JavaScript (Node.js)",
        aliases=("javascript", "js", "node", "nodejs", "node.js"),
        source_filename="main.js",
        monaco_language="javascript",
        is_compiled=False,
        match_patterns=(re.compile(r"javascript\s*\(\s*node\.?js", re.IGNORECASE), re.compile(r"^\s*node\.?js\b", re.IGNORECASE)),
        preferred_keywords=("node",),
    ),
    LanguageSpec(
        key="c",
        display_name="C",
        aliases=("c", "gcc"),
        source_filename="main.c",
        monaco_language="c",
        is_compiled=True,
        match_patterns=(re.compile(r"^\s*c\s*\(", re.IGNORECASE),),
        exclude_patterns=(
            re.compile(r"c\+\+", re.IGNORECASE),
            re.compile(r"c#", re.IGNORECASE),
            re.compile(r"clojure", re.IGNORECASE),
            re.compile(r"cobol", re.IGNORECASE),
            re.compile(r"common lisp", re.IGNORECASE),
        ),
        preferred_keywords=("gcc",),
    ),
    LanguageSpec(
        key="go",
        display_name="Go",
        aliases=("go", "golang"),
        source_filename="main.go",
        monaco_language="go",
        is_compiled=True,
        match_patterns=(re.compile(r"^\s*go\s*\(", re.IGNORECASE), re.compile(r"^\s*golang\b", re.IGNORECASE)),
        exclude_patterns=(re.compile(r"groovy", re.IGNORECASE),),
        preferred_keywords=("go",),
    ),
)

_SPEC_BY_KEY: dict[str, LanguageSpec] = {spec.key: spec for spec in LANGUAGE_SPECS}
_ALIAS_TO_KEY: dict[str, str] = {}
for _spec in LANGUAGE_SPECS:
    _ALIAS_TO_KEY[_spec.key.lower()] = _spec.key
    for _alias in _spec.aliases:
        _ALIAS_TO_KEY[_alias.lower()] = _spec.key

_VERSION_RE = re.compile(r"(\d+)(?:\.(\d+))?(?:\.(\d+))?")


def _parse_version_tuple(name: str) -> tuple[int, int, int]:
    """Extract highest numeric version tuple (major, minor, patch) for ranking candidates."""
    best = (0, 0, 0)
    for match in _VERSION_RE.finditer(name):
        major = int(match.group(1))
        minor = int(match.group(2) or 0)
        patch = int(match.group(3) or 0)
        candidate = (major, minor, patch)
        if candidate > best:
            best = candidate
    return best


def normalize_language_key(raw: str) -> Optional[str]:
    """Map an input language name/alias to its canonical key."""
    return _ALIAS_TO_KEY.get(raw.strip().lower())


def get_required_language_keys() -> list[str]:
    return [spec.key for spec in LANGUAGE_SPECS]


def _pick_best_candidate(spec: LanguageSpec, judge0_languages: list[dict[str, object]]) -> Optional[dict[str, object]]:
    """Select the best matching Judge0 language entry for a canonical spec."""
    candidates: list[dict[str, object]] = []
    for entry in judge0_languages:
        name = str(entry.get("name", ""))
        if any(excl.search(name) for excl in spec.exclude_patterns):
            continue
        if any(pat.search(name) for pat in spec.match_patterns):
            candidates.append(entry)

    if not candidates:
        return None

    def score(entry: dict[str, object]) -> tuple[int, int, tuple[int, int, int], int]:
        name = str(entry.get("name", ""))
        lower = name.lower()
        pref_score = sum(1 for kw in spec.preferred_keywords if kw in lower)
        # Prefer standard GCC over Clang only when both exist, and avoid deprecated tags
        not_deprecated = 0 if "deprecated" in lower else 1
        version = _parse_version_tuple(name)
        lang_id = int(entry.get("id", 0))  # type: ignore[arg-type]
        return (not_deprecated, pref_score, version, lang_id)

    return max(candidates, key=score)


class LanguageService:
    """Fetches, resolves, and caches actual Judge0 language IDs at runtime."""

    def __init__(self, settings: Settings, judge0_service: Judge0Service) -> None:
        self.settings = settings
        self.judge0 = judge0_service
        self._lock = asyncio.Lock()
        self._cache_expires_at: float = 0.0
        self._resolved: dict[str, LanguageInfo] = {}
        self._by_judge0_id: dict[int, LanguageInfo] = {}
        self._missing: list[str] = []
        self._judge0_total: int = 0
        self._fetched_at: Optional[str] = None

    def _is_cache_valid(self) -> bool:
        return bool(self._resolved) and time.monotonic() < self._cache_expires_at

    async def get_languages_response(self, *, force_refresh: bool = False) -> LanguagesResponse:
        cached = await self._ensure_loaded(force_refresh=force_refresh)
        ordered = [self._resolved[spec.key] for spec in LANGUAGE_SPECS if spec.key in self._resolved]
        return LanguagesResponse(
            count=len(ordered),
            languages=ordered,
            missing_languages=list(self._missing),
            judge0_total_languages=self._judge0_total,
            cached=cached,
            fetched_at=self._fetched_at,
        )

    async def resolve_language(self, raw_language: str) -> LanguageInfo:
        """
        Resolve a canonical language key or alias (e.g. 'python', 'c++', 'golang')
        against the live Judge0 /languages registry.
        """
        key = normalize_language_key(raw_language)
        if key is None:
            raise UnsupportedLanguageError(raw_language, get_required_language_keys())

        await self._ensure_loaded(force_refresh=False)
        info = self._resolved.get(key)
        if info is None:
            # Retry once with a fresh fetch in case Judge0 languages were updated.
            await self._ensure_loaded(force_refresh=True)
            info = self._resolved.get(key)
        if info is None:
            raise UnsupportedLanguageError(raw_language, list(self._resolved.keys()))
        return info

    def lookup_key_by_judge0_id(self, judge0_id: Optional[int]) -> Optional[str]:
        if judge0_id is None:
            return None
        info = self._by_judge0_id.get(judge0_id)
        return info.key if info else None

    async def _ensure_loaded(self, *, force_refresh: bool) -> bool:
        if not force_refresh and self._is_cache_valid():
            return True

        async with self._lock:
            if not force_refresh and self._is_cache_valid():
                return True

            raw_languages = await self.judge0.fetch_languages()
            by_id: dict[int, dict[str, object]] = {
                int(entry["id"]): entry for entry in raw_languages
            }

            resolved: dict[str, LanguageInfo] = {}
            reverse_map: dict[int, LanguageInfo] = {}
            missing: list[str] = []

            for spec in LANGUAGE_SPECS:
                override_id = self.settings.get_language_override(spec.key)
                if override_id is not None:
                    matched_entry = by_id.get(override_id)
                    if matched_entry is None:
                        logger.error(
                            "Configured override ID %s for '%s' does not exist on Judge0.",
                            override_id,
                            spec.key,
                        )
                        missing.append(spec.key)
                        continue
                    info = LanguageInfo(
                        key=spec.key,
                        display_name=spec.display_name,
                        judge0_id=override_id,
                        judge0_name=str(matched_entry["name"]),
                        aliases=list(spec.aliases),
                        source_filename=spec.source_filename,
                        monaco_language=spec.monaco_language,
                        is_compiled=spec.is_compiled,
                        supports_function_harness=True,
                        resolution_source="env_override",
                    )
                else:
                    matched_entry = _pick_best_candidate(spec, raw_languages)
                    if matched_entry is None:
                        logger.warning("Could not dynamically resolve required language '%s' from Judge0.", spec.key)
                        missing.append(spec.key)
                        continue
                    info = LanguageInfo(
                        key=spec.key,
                        display_name=spec.display_name,
                        judge0_id=int(matched_entry["id"]),  # type: ignore[arg-type]
                        judge0_name=str(matched_entry["name"]),
                        aliases=list(spec.aliases),
                        source_filename=spec.source_filename,
                        monaco_language=spec.monaco_language,
                        is_compiled=spec.is_compiled,
                        supports_function_harness=True,
                        resolution_source="dynamic",
                    )

                resolved[spec.key] = info
                reverse_map[info.judge0_id] = info

            self._resolved = resolved
            self._by_judge0_id = reverse_map
            self._missing = missing
            self._judge0_total = len(raw_languages)
            self._fetched_at = datetime.now(timezone.utc).isoformat()
            self._cache_expires_at = time.monotonic() + self.settings.LANGUAGE_CACHE_TTL_SECONDS
            return False
