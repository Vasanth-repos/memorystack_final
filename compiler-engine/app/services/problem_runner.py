"""Problem execution runner for STDIO and function-based LeetCode-style problems."""

from __future__ import annotations

import json
import math
from typing import Any, Optional

from fastapi import HTTPException, status

from app.core.config import Settings
from app.schemas.execution import DiagnosticItem, ExecutionResponse, ExecutionStatus
from app.schemas.problem import (
    ComparisonMode,
    ExecutionMode,
    ProblemMetadata,
    RunTestsRequest,
    RunTestsResponse,
    TestCaseInput,
    TestCaseResult,
)
from app.services.execution_service import ExecutionService
from app.services.harness_service import (
    RESULT_END_MARKER,
    RESULT_START_MARKER,
    HarnessGenerationError,
    generate_harness,
)
from app.services.language_service import LanguageService


def _normalize_text(text: str, *, ignore_trailing_whitespace: bool, case_sensitive: bool) -> str:
    out = text.replace("\r\n", "\n").replace("\r", "\n")
    if ignore_trailing_whitespace:
        out = "\n".join(line.rstrip() for line in out.split("\n")).rstrip()
    if not case_sensitive:
        out = out.lower()
    return out


def _values_equal(actual: Any, expected: Any, problem: ProblemMetadata) -> bool:
    if problem.comparison_mode == ComparisonMode.FLOAT:
        if isinstance(actual, (int, float)) and isinstance(expected, (int, float)):
            return math.isclose(float(actual), float(expected), rel_tol=problem.float_tolerance, abs_tol=problem.float_tolerance)
        if isinstance(actual, list) and isinstance(expected, list) and len(actual) == len(expected):
            return all(_values_equal(a, e, problem) for a, e in zip(actual, expected))
        return False

    if problem.comparison_mode == ComparisonMode.TOKENS:
        a_tokens = str(actual).split()
        e_tokens = str(expected).split()
        if not problem.case_sensitive:
            a_tokens = [t.lower() for t in a_tokens]
            e_tokens = [t.lower() for t in e_tokens]
        return a_tokens == e_tokens

    if problem.comparison_mode == ComparisonMode.EXACT:
        a_str = _normalize_text(
            "" if actual is None else str(actual),
            ignore_trailing_whitespace=problem.ignore_trailing_whitespace,
            case_sensitive=problem.case_sensitive,
        )
        e_str = _normalize_text(
            "" if expected is None else str(expected),
            ignore_trailing_whitespace=problem.ignore_trailing_whitespace,
            case_sensitive=problem.case_sensitive,
        )
        return a_str == e_str

    # JSON comparison (default for function mode)
    if type(actual) is bool or type(expected) is bool:
        return type(actual) is type(expected) and actual == expected
    if isinstance(actual, (int, float)) and isinstance(expected, (int, float)):
        return math.isclose(float(actual), float(expected), rel_tol=problem.float_tolerance, abs_tol=problem.float_tolerance)
    if isinstance(actual, str) and isinstance(expected, str):
        if problem.case_sensitive:
            return actual == expected
        return actual.lower() == expected.lower()
    if isinstance(actual, list) and isinstance(expected, list):
        if len(actual) != len(expected):
            return False
        if problem.unordered_list_comparison:
            unmatched = list(expected)
            for item in actual:
                found_idx = None
                for i, candidate in enumerate(unmatched):
                    if _values_equal(item, candidate, problem):
                        found_idx = i
                        break
                if found_idx is None:
                    return False
                unmatched.pop(found_idx)
            return True
        return all(_values_equal(a, e, problem) for a, e in zip(actual, expected))
    if isinstance(actual, dict) and isinstance(expected, dict):
        if set(actual.keys()) != set(expected.keys()):
            return False
        return all(_values_equal(actual[k], expected[k], problem) for k in actual)
    return actual == expected


def _parse_harness_output(stdout: str) -> tuple[dict[int, dict[str, Any]], str]:
    """Extract marker-delimited JSON payloads from stdout and return remaining user stdout."""
    parsed: dict[int, dict[str, Any]] = {}
    user_lines: list[str] = []
    for line in stdout.splitlines():
        start = line.find(RESULT_START_MARKER)
        end = line.find(RESULT_END_MARKER)
        if start != -1 and end != -1 and end > start:
            raw_json = line[start + len(RESULT_START_MARKER) : end]
            try:
                payload = json.loads(raw_json)
                if isinstance(payload, dict) and "index" in payload:
                    parsed[int(payload["index"])] = payload
            except Exception:
                user_lines.append(line)
            prefix = line[:start]
            suffix = line[end + len(RESULT_END_MARKER) :]
            leftover = (prefix + suffix).strip()
            if leftover:
                user_lines.append(leftover)
        else:
            user_lines.append(line)
    return parsed, "\n".join(user_lines).strip()


def _mask_if_hidden(
    result: TestCaseResult, include_hidden_details: bool
) -> TestCaseResult:
    if result.is_hidden and not include_hidden_details:
        result.input = None
        result.expected_output = None
        result.actual_output = None
        result.stdout = None
    return result


class ProblemRunnerService:
    """Executes coding problem test suites independently of core ExecutionService."""

    def __init__(
        self,
        settings: Settings,
        execution_service: ExecutionService,
        language_service: LanguageService,
    ) -> None:
        self.settings = settings
        self.execution = execution_service
        self.languages = language_service

    async def run_tests(self, request: RunTestsRequest) -> RunTestsResponse:
        if len(request.test_cases) > self.settings.MAX_TEST_CASES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "error": "too_many_test_cases",
                    "message": f"Maximum allowed test cases per request is {self.settings.MAX_TEST_CASES}.",
                },
            )

        lang_info = await self.languages.resolve_language(request.language)

        if request.problem.execution_mode == ExecutionMode.STDIO:
            return await self._run_stdio_tests(request, lang_info.key, lang_info.judge0_id, lang_info.judge0_name)

        return await self._run_function_tests(request, lang_info.key, lang_info.judge0_id, lang_info.judge0_name)

    async def _run_stdio_tests(
        self,
        request: RunTestsRequest,
        language_key: str,
        language_id: int,
        language_name: str,
    ) -> RunTestsResponse:
        results: list[TestCaseResult] = []
        tokens: list[str] = []
        total_time = 0.0
        has_time = False
        max_memory: Optional[int] = None
        first_compile_output: Optional[str] = None
        first_stderr: Optional[str] = None
        all_diagnostics: list[DiagnosticItem] = []

        for idx, tc in enumerate(request.test_cases, start=1):
            exec_resp = await self.execution.execute_internal(
                language_key=language_key,
                language_id=language_id,
                language_name=language_name,
                source_code=request.source_code,
                stdin=tc.stdin,
                limits=request.limits,
                max_wait_seconds=request.max_wait_seconds,
            )
            tokens.append(exec_resp.token)
            if exec_resp.time_seconds is not None:
                total_time += exec_resp.time_seconds
                has_time = True
            if exec_resp.memory_kb is not None:
                max_memory = max(max_memory, exec_resp.memory_kb) if max_memory is not None else exec_resp.memory_kb

            if exec_resp.status in (
                ExecutionStatus.COMPILATION_ERROR,
                ExecutionStatus.COMPILATION_TIME_LIMIT_EXCEEDED,
            ):
                first_compile_output = first_compile_output or exec_resp.compile_output
                all_diagnostics.extend(exec_resp.diagnostics)
                # Abort remaining cases on compilation failure to save resources.
                for rem_idx in range(idx, len(request.test_cases) + 1):
                    rem_tc = request.test_cases[rem_idx - 1]
                    results.append(
                        _mask_if_hidden(
                            TestCaseResult(
                                index=rem_idx,
                                id=rem_tc.id,
                                is_hidden=rem_tc.is_hidden,
                                passed=False,
                                status=exec_resp.status,
                                input=rem_tc.stdin,
                                expected_output=rem_tc.expected_output,
                                compile_output=exec_resp.compile_output,
                                error_message="Compilation failed.",
                                diagnostics=exec_resp.diagnostics,
                            ),
                            request.include_hidden_details,
                        )
                    )
                break

            actual = exec_resp.stdout or ""
            passed = False
            case_status = exec_resp.status
            if exec_resp.status == ExecutionStatus.ACCEPTED:
                passed = _values_equal(actual, tc.expected_output, request.problem)
                case_status = ExecutionStatus.ACCEPTED if passed else ExecutionStatus.WRONG_ANSWER
            else:
                first_stderr = first_stderr or exec_resp.stderr
                all_diagnostics.extend(exec_resp.diagnostics)

            results.append(
                _mask_if_hidden(
                    TestCaseResult(
                        index=idx,
                        id=tc.id,
                        is_hidden=tc.is_hidden,
                        passed=passed,
                        status=case_status,
                        input=tc.stdin,
                        expected_output=tc.expected_output,
                        actual_output=actual,
                        stdout=exec_resp.stdout,
                        stderr=exec_resp.stderr,
                        compile_output=exec_resp.compile_output,
                        error_message=None if passed else (exec_resp.message or exec_resp.stderr),
                        time_seconds=exec_resp.time_seconds,
                        memory_kb=exec_resp.memory_kb,
                        diagnostics=exec_resp.diagnostics,
                    ),
                    request.include_hidden_details,
                )
            )

        return self._aggregate(
            language_key=language_key,
            language_id=language_id,
            language_name=language_name,
            execution_mode=ExecutionMode.STDIO,
            results=results,
            tokens=tokens,
            compile_output=first_compile_output,
            stderr=first_stderr,
            diagnostics=all_diagnostics,
            total_time=round(total_time, 6) if has_time else None,
            max_memory=max_memory,
        )

    async def _run_function_tests(
        self,
        request: RunTestsRequest,
        language_key: str,
        language_id: int,
        language_name: str,
    ) -> RunTestsResponse:
        if request.isolate_test_cases:
            return await self._run_function_tests_isolated(request, language_key, language_id, language_name)

        try:
            harness = generate_harness(
                language_key,
                request.source_code,
                request.problem,
                request.test_cases,
            )
        except HarnessGenerationError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail={"error": "harness_generation_failed", "message": str(exc)},
            ) from exc

        exec_resp = await self.execution.execute_internal(
            language_key=language_key,
            language_id=language_id,
            language_name=language_name,
            source_code=harness.source_code,
            stdin=harness.stdin,
            limits=request.limits,
            max_wait_seconds=request.max_wait_seconds,
        )
        return self._evaluate_function_execution(
            request=request,
            exec_resp=exec_resp,
            language_key=language_key,
            language_id=language_id,
            language_name=language_name,
        )

    async def _run_function_tests_isolated(
        self,
        request: RunTestsRequest,
        language_key: str,
        language_id: int,
        language_name: str,
    ) -> RunTestsResponse:
        results: list[TestCaseResult] = []
        tokens: list[str] = []
        total_time = 0.0
        has_time = False
        max_memory: Optional[int] = None
        first_compile_output: Optional[str] = None
        first_stderr: Optional[str] = None
        all_diagnostics: list[DiagnosticItem] = []

        for idx, tc in enumerate(request.test_cases, start=1):
            try:
                harness = generate_harness(language_key, request.source_code, request.problem, [tc])
            except HarnessGenerationError as exc:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail={"error": "harness_generation_failed", "message": str(exc)},
                ) from exc

            exec_resp = await self.execution.execute_internal(
                language_key=language_key,
                language_id=language_id,
                language_name=language_name,
                source_code=harness.source_code,
                stdin=harness.stdin,
                limits=request.limits,
                max_wait_seconds=request.max_wait_seconds,
            )
            tokens.append(exec_resp.token)
            if exec_resp.time_seconds is not None:
                total_time += exec_resp.time_seconds
                has_time = True
            if exec_resp.memory_kb is not None:
                max_memory = max(max_memory, exec_resp.memory_kb) if max_memory is not None else exec_resp.memory_kb

            single = self._evaluate_single_function_case(idx, tc, exec_resp, request)
            results.append(single)
            first_compile_output = first_compile_output or exec_resp.compile_output
            first_stderr = first_stderr or exec_resp.stderr
            all_diagnostics.extend(exec_resp.diagnostics)

            if exec_resp.status in (
                ExecutionStatus.COMPILATION_ERROR,
                ExecutionStatus.COMPILATION_TIME_LIMIT_EXCEEDED,
            ):
                for rem_idx in range(idx + 1, len(request.test_cases) + 1):
                    rem_tc = request.test_cases[rem_idx - 1]
                    results.append(
                        _mask_if_hidden(
                            TestCaseResult(
                                index=rem_idx,
                                id=rem_tc.id,
                                is_hidden=rem_tc.is_hidden,
                                passed=False,
                                status=exec_resp.status,
                                input=rem_tc.inputs,
                                expected_output=rem_tc.expected_output,
                                compile_output=exec_resp.compile_output,
                                error_message="Compilation failed.",
                                diagnostics=exec_resp.diagnostics,
                            ),
                            request.include_hidden_details,
                        )
                    )
                break

        return self._aggregate(
            language_key=language_key,
            language_id=language_id,
            language_name=language_name,
            execution_mode=ExecutionMode.FUNCTION,
            results=results,
            tokens=tokens,
            compile_output=first_compile_output,
            stderr=first_stderr,
            diagnostics=all_diagnostics,
            total_time=round(total_time, 6) if has_time else None,
            max_memory=max_memory,
        )

    def _evaluate_function_execution(
        self,
        *,
        request: RunTestsRequest,
        exec_resp: ExecutionResponse,
        language_key: str,
        language_id: int,
        language_name: str,
    ) -> RunTestsResponse:
        parsed_cases, user_stdout = _parse_harness_output(exec_resp.stdout or "")
        results: list[TestCaseResult] = []

        for idx, tc in enumerate(request.test_cases, start=1):
            entry = parsed_cases.get(idx)
            if entry is not None:
                if entry.get("ok"):
                    actual = entry.get("result")
                    passed = _values_equal(actual, tc.expected_output, request.problem)
                    case_status = ExecutionStatus.ACCEPTED if passed else ExecutionStatus.WRONG_ANSWER
                    res = TestCaseResult(
                        index=idx,
                        id=tc.id,
                        is_hidden=tc.is_hidden,
                        passed=passed,
                        status=case_status,
                        input=tc.inputs,
                        expected_output=tc.expected_output,
                        actual_output=actual,
                        stdout=user_stdout or None,
                        time_seconds=exec_resp.time_seconds,
                        memory_kb=exec_resp.memory_kb,
                    )
                else:
                    res = TestCaseResult(
                        index=idx,
                        id=tc.id,
                        is_hidden=tc.is_hidden,
                        passed=False,
                        status=ExecutionStatus.RUNTIME_ERROR,
                        input=tc.inputs,
                        expected_output=tc.expected_output,
                        stdout=user_stdout or None,
                        stderr=entry.get("error"),
                        error_message=entry.get("error"),
                        time_seconds=exec_resp.time_seconds,
                        memory_kb=exec_resp.memory_kb,
                    )
            else:
                # Process failed before emitting this test case (compile error, syntax error, SIGSEGV, TLE, etc.)
                fallback_status = (
                    ExecutionStatus.INTERNAL_ERROR
                    if exec_resp.status == ExecutionStatus.ACCEPTED
                    else exec_resp.status
                )
                err_msg = (
                    exec_resp.compile_output
                    or exec_resp.stderr
                    or exec_resp.message
                    or f"Test case #{idx} did not produce a harness result."
                )
                res = TestCaseResult(
                    index=idx,
                    id=tc.id,
                    is_hidden=tc.is_hidden,
                    passed=False,
                    status=fallback_status,
                    input=tc.inputs,
                    expected_output=tc.expected_output,
                    stdout=user_stdout or None,
                    stderr=exec_resp.stderr,
                    compile_output=exec_resp.compile_output,
                    error_message=err_msg,
                    time_seconds=exec_resp.time_seconds,
                    memory_kb=exec_resp.memory_kb,
                    diagnostics=exec_resp.diagnostics,
                )
            results.append(_mask_if_hidden(res, request.include_hidden_details))

        return self._aggregate(
            language_key=language_key,
            language_id=language_id,
            language_name=language_name,
            execution_mode=ExecutionMode.FUNCTION,
            results=results,
            tokens=[exec_resp.token],
            compile_output=exec_resp.compile_output,
            stderr=exec_resp.stderr,
            diagnostics=exec_resp.diagnostics,
            total_time=exec_resp.time_seconds,
            max_memory=exec_resp.memory_kb,
        )

    def _evaluate_single_function_case(
        self,
        idx: int,
        tc: TestCaseInput,
        exec_resp: ExecutionResponse,
        request: RunTestsRequest,
    ) -> TestCaseResult:
        parsed_cases, user_stdout = _parse_harness_output(exec_resp.stdout or "")
        entry = parsed_cases.get(1)
        if entry is not None:
            if entry.get("ok"):
                actual = entry.get("result")
                passed = _values_equal(actual, tc.expected_output, request.problem)
                res = TestCaseResult(
                    index=idx,
                    id=tc.id,
                    is_hidden=tc.is_hidden,
                    passed=passed,
                    status=ExecutionStatus.ACCEPTED if passed else ExecutionStatus.WRONG_ANSWER,
                    input=tc.inputs,
                    expected_output=tc.expected_output,
                    actual_output=actual,
                    stdout=user_stdout or None,
                    time_seconds=exec_resp.time_seconds,
                    memory_kb=exec_resp.memory_kb,
                )
            else:
                res = TestCaseResult(
                    index=idx,
                    id=tc.id,
                    is_hidden=tc.is_hidden,
                    passed=False,
                    status=ExecutionStatus.RUNTIME_ERROR,
                    input=tc.inputs,
                    expected_output=tc.expected_output,
                    stdout=user_stdout or None,
                    stderr=entry.get("error"),
                    error_message=entry.get("error"),
                    time_seconds=exec_resp.time_seconds,
                    memory_kb=exec_resp.memory_kb,
                )
        else:
            fallback_status = (
                ExecutionStatus.INTERNAL_ERROR
                if exec_resp.status == ExecutionStatus.ACCEPTED
                else exec_resp.status
            )
            res = TestCaseResult(
                index=idx,
                id=tc.id,
                is_hidden=tc.is_hidden,
                passed=False,
                status=fallback_status,
                input=tc.inputs,
                expected_output=tc.expected_output,
                stdout=user_stdout or None,
                stderr=exec_resp.stderr,
                compile_output=exec_resp.compile_output,
                error_message=exec_resp.compile_output or exec_resp.stderr or exec_resp.message,
                time_seconds=exec_resp.time_seconds,
                memory_kb=exec_resp.memory_kb,
                diagnostics=exec_resp.diagnostics,
            )
        return _mask_if_hidden(res, request.include_hidden_details)

    @staticmethod
    def _aggregate(
        *,
        language_key: str,
        language_id: int,
        language_name: str,
        execution_mode: ExecutionMode,
        results: list[TestCaseResult],
        tokens: list[str],
        compile_output: Optional[str],
        stderr: Optional[str],
        diagnostics: list[DiagnosticItem],
        total_time: Optional[float],
        max_memory: Optional[int],
    ) -> RunTestsResponse:
        total = len(results)
        passed_count = sum(1 for r in results if r.passed)
        failed_count = total - passed_count
        public_results = [r for r in results if not r.is_hidden]
        hidden_results = [r for r in results if r.is_hidden]
        all_passed = total > 0 and failed_count == 0

        if all_passed:
            overall = ExecutionStatus.ACCEPTED
        else:
            first_failed = next((r for r in results if not r.passed), None)
            overall = first_failed.status if first_failed else ExecutionStatus.INTERNAL_ERROR

        return RunTestsResponse(
            language=language_key,
            language_id=language_id,
            language_name=language_name,
            execution_mode=execution_mode,
            status=overall,
            all_passed=all_passed,
            total_tests=total,
            passed_count=passed_count,
            failed_count=failed_count,
            public_passed_count=sum(1 for r in public_results if r.passed),
            public_total_count=len(public_results),
            hidden_passed_count=sum(1 for r in hidden_results if r.passed),
            hidden_total_count=len(hidden_results),
            compile_output=compile_output,
            stderr=stderr,
            diagnostics=diagnostics,
            total_time_seconds=total_time,
            max_memory_kb=max_memory,
            results=results,
            submission_tokens=tokens,
        )
