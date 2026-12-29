"""Unit tests for status classification, diagnostics parsing, and execution service."""

from __future__ import annotations

import pytest

from app.core.diagnostics import classify_execution_status, extract_diagnostics
from app.schemas.execution import ExecutionStatus
from app.services.execution_service import _truncate_text
from app.services.judge0_service import decode_b64, encode_b64


def test_base64_roundtrip_unicode() -> None:
    sample = "Hello 世界\nline2\x00tail"
    assert decode_b64(encode_b64(sample)) == sample


def test_status_classification_all_categories() -> None:
    assert classify_execution_status(1, "python3", None, None, None) == ExecutionStatus.QUEUED
    assert classify_execution_status(2, "python3", None, None, None) == ExecutionStatus.PROCESSING
    assert classify_execution_status(3, "python3", None, None, None) == ExecutionStatus.ACCEPTED
    assert classify_execution_status(4, "python3", None, None, None) == ExecutionStatus.WRONG_ANSWER
    assert classify_execution_status(5, "cpp", None, None, None) == ExecutionStatus.TIME_LIMIT_EXCEEDED
    assert classify_execution_status(6, "cpp", "main.cpp:3:1: error: expected ';'", None, None) == ExecutionStatus.COMPILATION_ERROR
    assert classify_execution_status(6, "cpp", "compilation timed out", None, None) == ExecutionStatus.COMPILATION_TIME_LIMIT_EXCEEDED
    assert classify_execution_status(7, "c", None, None, None) == ExecutionStatus.SEGMENTATION_FAULT
    assert classify_execution_status(8, "c", None, None, None) == ExecutionStatus.OUTPUT_LIMIT_EXCEEDED
    assert classify_execution_status(9, "c", None, None, None) == ExecutionStatus.RUNTIME_ERROR
    assert classify_execution_status(11, "python3", None, "SyntaxError: invalid syntax", None) == ExecutionStatus.SYNTAX_ERROR
    assert classify_execution_status(11, "javascript", None, "SyntaxError: Unexpected token", None) == ExecutionStatus.SYNTAX_ERROR
    assert classify_execution_status(11, "php", None, "PHP Parse error: syntax error", None) == ExecutionStatus.SYNTAX_ERROR
    assert classify_execution_status(11, "ruby", None, "main.rb:1: syntax error", None) == ExecutionStatus.SYNTAX_ERROR
    assert classify_execution_status(11, "python3", None, "MemoryError", None) == ExecutionStatus.MEMORY_LIMIT_EXCEEDED
    assert classify_execution_status(13, "go", None, None, "Internal error") == ExecutionStatus.INTERNAL_ERROR


@pytest.mark.parametrize(
    "lang,compile_out,stderr,expected_line,expected_substring",
    [
        ("cpp", "main.cpp:12:5: error: expected ';' before 'return'", None, 12, "expected ';'"),
        ("c", "main.c:4:10: fatal error: missing.h: No such file or directory", None, 4, "missing.h"),
        ("java", "Main.java:7: error: ';' expected", None, 7, "';' expected"),
        ("python3", None, '  File "script.py", line 3\n    x = (\n         ^\nSyntaxError: \'(\' was never closed', 3, "SyntaxError"),
        ("php", None, "PHP Parse error:  syntax error, unexpected token \"}\" in /box/script.php on line 5", 5, "syntax error"),
        ("ruby", None, "script.rb:2:in `<main>': undefined local variable or method `foo' (NameError)", 2, "NameError"),
        ("javascript", None, "/box/script.js:9\nconst a = (;\n          ^\nSyntaxError: Unexpected token ';'", 9, "SyntaxError"),
        ("go", "./main.go:8:14: undefined: fmt", None, 8, "undefined: fmt"),
    ],
)
def test_extract_diagnostics_all_8_languages(
    lang: str,
    compile_out: str | None,
    stderr: str | None,
    expected_line: int,
    expected_substring: str,
) -> None:
    items = extract_diagnostics(lang, compile_out, stderr)
    assert len(items) >= 1
    assert items[0].line == expected_line
    assert expected_substring in items[0].message


def test_output_truncation() -> None:
    text = "a" * 200
    out, truncated = _truncate_text(text, 50)
    assert truncated is True
    assert out is not None
    assert "[output truncated]" in out
    same, truncated2 = _truncate_text("short", 50)
    assert truncated2 is False
    assert same == "short"
