"""Unit tests for structured harness generation and ProblemRunnerService."""

from __future__ import annotations

import base64
import json

import httpx
import pytest

from app.schemas.execution import ExecutionStatus
from app.schemas.problem import (
    ComparisonMode,
    ExecutionMode,
    ParameterSpec,
    ProblemMetadata,
    RunTestsRequest,
    TestCaseInput,
)
from app.services.harness_service import (
    RESULT_END_MARKER,
    RESULT_START_MARKER,
    HarnessGenerationError,
    generate_harness,
)
from tests.conftest import FakeJudge0Router, b64


@pytest.mark.parametrize(
    "language,code",
    [
        ("python3", "def twoSum(nums, target):\n    return [0, 1]"),
        ("javascript", "function twoSum(nums, target) { return [0, 1]; }"),
        ("cpp", "std::vector<int> twoSum(std::vector<int>& nums, int target) { return {0, 1}; }"),
        ("java", "class Solution { public int[] twoSum(int[] nums, int target) { return new int[]{0, 1}; } }"),
        ("php", "<?php function twoSum($nums, $target) { return [0, 1]; }"),
        ("ruby", "def twoSum(nums, target)\n  [0, 1]\nend"),
        ("c", "int* twoSum(int* nums, int numsSize, int target, int* returnSize) { *returnSize = 2; return NULL; }"),
        ("go", "func twoSum(nums []int, target int) []int { return []int{0, 1} }"),
    ],
)
def test_generate_harness_all_8_languages(language: str, code: str) -> None:
    problem = ProblemMetadata(
        id="two-sum",
        execution_mode=ExecutionMode.FUNCTION,
        function_name="twoSum",
        parameters=[
            ParameterSpec(name="nums", type="list[int]"),
            ParameterSpec(name="target", type="int"),
        ],
        return_type="list[int]",
    )
    cases = [
        TestCaseInput(id="c1", inputs=[[2, 7, 11, 15], 9], expected_output=[0, 1]),
        TestCaseInput(id="c2", inputs=[[3, 2, 4], 6], expected_output=[1, 2], is_hidden=True),
    ]
    harness = generate_harness(language, code, problem, cases)
    assert harness.language == language
    assert "twoSum" in harness.source_code
    assert RESULT_START_MARKER in harness.source_code
    assert RESULT_END_MARKER in harness.source_code


def test_cpp_method_and_function_call_styles() -> None:
    cases = [TestCaseInput(inputs=[[2, 7, 11, 15], 9], expected_output=[0, 1])]
    fn_problem = ProblemMetadata(
        execution_mode=ExecutionMode.FUNCTION,
        function_name="twoSum",
        class_name="Solution",
        call_style="function",
        parameters=[ParameterSpec(name="nums", type="list[int]"), ParameterSpec(name="target", type="int")],
        return_type="list[int]",
    )
    method_problem = ProblemMetadata(
        execution_mode=ExecutionMode.FUNCTION,
        function_name="twoSum",
        class_name="Solution",
        call_style="method",
        parameters=[ParameterSpec(name="nums", type="list[int]"), ParameterSpec(name="target", type="int")],
        return_type="list[int]",
    )
    fn_h = generate_harness("cpp", "std::vector<int> twoSum(std::vector<int>& nums, int target) { return {0, 1}; }", fn_problem, cases)
    method_h = generate_harness("cpp", "class Solution { public: std::vector<int> twoSum(std::vector<int>& nums, int target) { return {0, 1}; } };", method_problem, cases)
    assert "twoSum(_a1_0, _a1_1)" in fn_h.source_code
    assert "Solution _ms_sol;" in method_h.source_code
    assert "_ms_sol.twoSum(_a1_0, _a1_1)" in method_h.source_code


def test_java_list_return_and_c_2d_list_return_harnesses() -> None:
    problem = ProblemMetadata(
        execution_mode=ExecutionMode.FUNCTION,
        function_name="permute",
        parameters=[ParameterSpec(name="nums", type="list[int]")],
        return_type="list[list[int]]",
    )
    cases = [TestCaseInput(inputs=[[1, 2]], expected_output=[[1, 2], [2, 1]])]
    java_h = generate_harness("java", "class Solution { public List<List<Integer>> permute(int[] nums) { return new ArrayList<>(); } }", problem, cases)
    assert "Object _res = _sol.permute(" in java_h.source_code
    assert "Collection<?>" in java_h.source_code

    c_h = generate_harness("c", "int** permute(int* nums, int numsSize, int* returnSize, int** returnColumnSizes) { *returnSize = 0; return NULL; }", problem, cases)
    assert "int** _res = permute(" in c_h.source_code
    assert "&_retColSizes1" in c_h.source_code


def test_harness_rejects_mismatched_input_type() -> None:
    problem = ProblemMetadata(
        execution_mode=ExecutionMode.FUNCTION,
        function_name="add",
        parameters=[ParameterSpec(name="a", type="int"), ParameterSpec(name="b", type="int")],
        return_type="int",
    )
    cases = [TestCaseInput(inputs=["not_an_int", 2], expected_output=3)]
    with pytest.raises(HarnessGenerationError):
        generate_harness("python3", "def add(a, b): return a + b", problem, cases)


async def test_run_tests_function_mode_hides_hidden_case_details(
    app_factory, fake_judge0: FakeJudge0Router
) -> None:
    def handler(body: dict, token: str) -> dict:
        line1 = f'{RESULT_START_MARKER}{json.dumps({"index": 1, "ok": True, "result": 5})}{RESULT_END_MARKER}'
        line2 = f'{RESULT_START_MARKER}{json.dumps({"index": 2, "ok": True, "result": 99})}{RESULT_END_MARKER}'
        return {
            "token": token,
            "language_id": body["language_id"],
            "status": {"id": 3, "description": "Accepted"},
            "stdout": b64(f"debug log\n{line1}\n{line2}\n"),
            "stderr": None,
            "compile_output": None,
            "message": None,
            "time": "0.020",
            "memory": 5120,
            "exit_code": 0,
            "exit_signal": None,
        }

    fake_judge0.submit_handler = handler
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/compiler/run-tests",
            json={
                "language": "python3",
                "source_code": "def add(a, b): return a + b",
                "problem": {
                    "execution_mode": "function",
                    "function_name": "add",
                    "parameters": [{"name": "a", "type": "int"}, {"name": "b", "type": "int"}],
                    "return_type": "int",
                },
                "test_cases": [
                    {"id": "pub", "inputs": [2, 3], "expected_output": 5, "is_hidden": False},
                    {"id": "hid", "inputs": [10, 20], "expected_output": 30, "is_hidden": True},
                ],
                "include_hidden_details": False,
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["all_passed"] is False
    assert data["passed_count"] == 1
    assert data["failed_count"] == 1
    assert data["public_passed_count"] == 1
    assert data["hidden_passed_count"] == 0
    assert data["status"] == ExecutionStatus.WRONG_ANSWER.value
    # Public shows details; hidden masks inputs/expected/actual
    assert data["results"][0]["input"] == [2, 3]
    assert data["results"][0]["actual_output"] == 5
    assert data["results"][1]["input"] is None
    assert data["results"][1]["expected_output"] is None
    assert data["results"][1]["actual_output"] is None


async def test_run_tests_stdio_mode_aborts_on_compile_error(
    app_factory, fake_judge0: FakeJudge0Router
) -> None:
    def handler(body: dict, token: str) -> dict:
        return {
            "token": token,
            "language_id": body["language_id"],
            "status": {"id": 6, "description": "Compilation Error"},
            "stdout": None,
            "stderr": None,
            "compile_output": b64("main.cpp:1:10: error: expected ';'"),
            "message": None,
            "time": None,
            "memory": None,
            "exit_code": None,
            "exit_signal": None,
        }

    fake_judge0.submit_handler = handler
    app = app_factory()
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/compiler/run-tests",
            json={
                "language": "cpp",
                "source_code": "int main() { return 0 ",
                "problem": {"execution_mode": "stdio", "comparison_mode": "tokens"},
                "test_cases": [
                    {"stdin": "1 2", "expected_output": "3"},
                    {"stdin": "4 5", "expected_output": "9"},
                ],
            },
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == ExecutionStatus.COMPILATION_ERROR.value
    assert data["failed_count"] == 2
    assert len(data["submission_tokens"]) == 1
    assert data["diagnostics"][0]["line"] == 1
