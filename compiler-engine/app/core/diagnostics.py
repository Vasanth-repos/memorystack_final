"""Execution status classification and compiler/runtime diagnostic extraction."""

from __future__ import annotations

import re
from typing import Optional

from app.schemas.execution import DiagnosticItem, ExecutionStatus

# Official Judge0 Community Edition status ID mapping.
JUDGE0_STATUS_MAP: dict[int, ExecutionStatus] = {
    1: ExecutionStatus.QUEUED,
    2: ExecutionStatus.PROCESSING,
    3: ExecutionStatus.ACCEPTED,
    4: ExecutionStatus.WRONG_ANSWER,
    5: ExecutionStatus.TIME_LIMIT_EXCEEDED,
    6: ExecutionStatus.COMPILATION_ERROR,
    7: ExecutionStatus.SEGMENTATION_FAULT,
    8: ExecutionStatus.OUTPUT_LIMIT_EXCEEDED,
    9: ExecutionStatus.RUNTIME_ERROR,  # SIGFPE
    10: ExecutionStatus.RUNTIME_ERROR,  # SIGABRT
    11: ExecutionStatus.RUNTIME_ERROR,  # NZEC
    12: ExecutionStatus.RUNTIME_ERROR,  # Other
    13: ExecutionStatus.INTERNAL_ERROR,
    14: ExecutionStatus.INTERNAL_ERROR,  # Exec Format Error
}

# Patterns indicating a syntax/parse error reported by interpreted languages on NZEC.
_SYNTAX_ERROR_PATTERNS: dict[str, tuple[str, ...]] = {
    "python3": ("SyntaxError:", "IndentationError:", "TabError:"),
    "javascript": ("SyntaxError:",),
    "php": ("Parse error:", "syntax error"),
    "ruby": ("SyntaxError", "syntax error"),
}

_MEMORY_LIMIT_PATTERNS = (
    "MemoryError",
    "OutOfMemoryError",
    "out of memory",
    "std::bad_alloc",
    "cannot allocate memory",
    "fatal error: runtime: out of memory",
    "JavaScript heap out of memory",
    "Allowed memory size of",
    "NoMemoryError",
)

_COMPILE_TIMEOUT_PATTERNS = (
    "compilation timed out",
    "compiler killed",
    "compile time limit exceeded",
)


def classify_execution_status(
    judge0_status_id: int,
    language_key: Optional[str],
    compile_output: Optional[str],
    stderr: Optional[str],
    message: Optional[str],
) -> ExecutionStatus:
    """
    Map Judge0 status ID + language-specific stderr/compile output into a
    precise ExecutionStatus without hiding original errors.
    """
    base = JUDGE0_STATUS_MAP.get(judge0_status_id, ExecutionStatus.INTERNAL_ERROR)
    combined_compile = (compile_output or "") + "\n" + (message or "")
    combined_stderr = (stderr or "") + "\n" + (message or "")

    # Detect compilation timeout explicitly.
    if base == ExecutionStatus.COMPILATION_ERROR:
        lowered = combined_compile.lower()
        if any(pat in lowered for pat in _COMPILE_TIMEOUT_PATTERNS):
            return ExecutionStatus.COMPILATION_TIME_LIMIT_EXCEEDED
        return ExecutionStatus.COMPILATION_ERROR

    # Detect memory exhaustion hints surfaced via stderr/message.
    if base in (ExecutionStatus.RUNTIME_ERROR, ExecutionStatus.SEGMENTATION_FAULT):
        if any(pat in combined_stderr for pat in _MEMORY_LIMIT_PATTERNS):
            return ExecutionStatus.MEMORY_LIMIT_EXCEEDED

    # For interpreted languages, Judge0 reports syntax errors as NZEC (11).
    if judge0_status_id == 11 and language_key:
        patterns = _SYNTAX_ERROR_PATTERNS.get(language_key, ())
        if any(pat in (stderr or "") for pat in patterns):
            return ExecutionStatus.SYNTAX_ERROR

    return base


# Language-specific diagnostic regexes (for extracting structured location metadata ONLY;
# raw compiler/stderr output is always returned verbatim alongside diagnostics).
_GCC_RE = re.compile(
    r"^(?P<file>[^:\s][^:]*):(?P<line>\d+):(?:(?P<col>\d+):)?\s*(?P<sev>fatal error|error|warning|note):\s*(?P<msg>.+)$",
    re.MULTILINE,
)
_JAVAC_RE = re.compile(
    r"^(?P<file>[^\s:]+\.java):(?P<line>\d+):\s*(?P<sev>error|warning):\s*(?P<msg>.+)$",
    re.MULTILINE,
)
_PYTHON_FILE_RE = re.compile(r'File "(?P<file>[^"]+)", line (?P<line>\d+)')
_PYTHON_ERR_RE = re.compile(
    r"^(?P<etype>[A-Za-z_][A-Za-z0-9_]*(?:Error|Exception|Warning)):\s*(?P<msg>.*)$",
    re.MULTILINE,
)
_PHP_RE = re.compile(
    r"PHP\s+(?P<sev>Parse error|Fatal error|Warning|Notice|Deprecated):\s*(?P<msg>.+?)\s+in\s+(?P<file>.+?)\s+on line\s+(?P<line>\d+)",
    re.MULTILINE,
)
_PHP_SHORT_RE = re.compile(
    r"(?P<sev>Parse error|Fatal error|Warning|Notice):\s*(?P<msg>.+?)\s+in\s+(?P<file>.+?)\s+on line\s+(?P<line>\d+)",
    re.MULTILINE,
)
_RUBY_RE = re.compile(
    r"^(?P<file>[^:\n]+):(?P<line>\d+)(?::in\s+`[^']*')?:\s*(?P<msg>.+)$",
    re.MULTILINE,
)
_NODE_HEADER_RE = re.compile(r"^(?P<file>[^\s:]+):(?P<line>\d+)\s*$", re.MULTILINE)
_NODE_ERR_RE = re.compile(
    r"^(?P<etype>(?:Syntax|Type|Reference|Range|URI|Eval)?Error):\s*(?P<msg>.+)$",
    re.MULTILINE,
)
_NODE_STACK_RE = re.compile(r"\((?P<file>[^():]+):(?P<line>\d+):(?P<col>\d+)\)")
_GO_RE = re.compile(
    r"^(?P<file>[^:\s]+\.go):(?P<line>\d+):(?:(?P<col>\d+):)?\s*(?P<msg>.+)$",
    re.MULTILINE,
)


def extract_diagnostics(
    language_key: Optional[str],
    compile_output: Optional[str],
    stderr: Optional[str],
    message: Optional[str] = None,
    max_items: int = 25,
) -> list[DiagnosticItem]:
    """Extract structured diagnostic items (file, line, column, message) from raw output."""
    text = "\n".join(part for part in (compile_output, stderr) if part and part.strip())
    if not text:
        if message and message.strip():
            return [DiagnosticItem(severity="error", message=message.strip())]
        return []

    items: list[DiagnosticItem] = []

    if language_key in ("c", "cpp"):
        for match in _GCC_RE.finditer(text):
            sev = "error" if "error" in match.group("sev") else match.group("sev")
            items.append(
                DiagnosticItem(
                    severity=sev,
                    message=match.group("msg").strip(),
                    file=match.group("file").strip(),
                    line=int(match.group("line")),
                    column=int(match.group("col")) if match.group("col") else None,
                )
            )
    elif language_key == "java":
        for match in _JAVAC_RE.finditer(text):
            items.append(
                DiagnosticItem(
                    severity=match.group("sev"),
                    message=match.group("msg").strip(),
                    file=match.group("file").strip(),
                    line=int(match.group("line")),
                )
            )
    elif language_key == "python3":
        file_matches = list(_PYTHON_FILE_RE.finditer(text))
        err_matches = list(_PYTHON_ERR_RE.finditer(text))
        last_file = file_matches[-1].group("file") if file_matches else None
        last_line = int(file_matches[-1].group("line")) if file_matches else None
        if err_matches:
            err = err_matches[-1]
            col = _extract_python_caret_column(text)
            items.append(
                DiagnosticItem(
                    severity="error",
                    message=f"{err.group('etype')}: {err.group('msg').strip()}",
                    file=last_file,
                    line=last_line,
                    column=col,
                )
            )
        elif file_matches:
            items.append(
                DiagnosticItem(
                    severity="error",
                    message=text.strip().splitlines()[-1],
                    file=last_file,
                    line=last_line,
                )
            )
    elif language_key == "php":
        matches = list(_PHP_RE.finditer(text)) or list(_PHP_SHORT_RE.finditer(text))
        for match in matches:
            sev_raw = match.group("sev").lower()
            sev = "warning" if sev_raw in ("warning", "notice", "deprecated") else "error"
            items.append(
                DiagnosticItem(
                    severity=sev,
                    message=match.group("msg").strip(),
                    file=match.group("file").strip(),
                    line=int(match.group("line")),
                )
            )
    elif language_key == "ruby":
        for match in _RUBY_RE.finditer(text):
            items.append(
                DiagnosticItem(
                    severity="error",
                    message=match.group("msg").strip(),
                    file=match.group("file").strip(),
                    line=int(match.group("line")),
                )
            )
    elif language_key == "javascript":
        header = _NODE_HEADER_RE.search(text)
        err = _NODE_ERR_RE.search(text)
        stack = _NODE_STACK_RE.search(text)
        if err:
            file_name = (
                header.group("file")
                if header
                else (stack.group("file") if stack else None)
            )
            line_num = (
                int(header.group("line"))
                if header
                else (int(stack.group("line")) if stack else None)
            )
            col_num = int(stack.group("col")) if stack else None
            items.append(
                DiagnosticItem(
                    severity="error",
                    message=f"{err.group('etype')}: {err.group('msg').strip()}",
                    file=file_name,
                    line=line_num,
                    column=col_num,
                )
            )
    elif language_key == "go":
        for match in _GO_RE.finditer(text):
            items.append(
                DiagnosticItem(
                    severity="error",
                    message=match.group("msg").strip(),
                    file=match.group("file").strip(),
                    line=int(match.group("line")),
                    column=int(match.group("col")) if match.group("col") else None,
                )
            )

    if not items and text.strip():
        first_line = next((ln.strip() for ln in text.splitlines() if ln.strip()), "")
        if first_line:
            items.append(DiagnosticItem(severity="error", message=first_line[:500]))

    return items[:max_items]


def _extract_python_caret_column(text: str) -> Optional[int]:
    """Extract 1-based column from a Python SyntaxError caret line if present."""
    for line in text.splitlines():
        if line.strip() and set(line.strip()) <= {"^", "~"}:
            idx = line.find("^")
            if idx >= 0:
                return idx + 1
    return None
