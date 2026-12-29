"""Schemas for LeetCode-style problem execution and structured harness metadata."""

from __future__ import annotations

from enum import Enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.schemas.execution import DiagnosticItem, ExecutionLimits, ExecutionStatus

SupportedParamType = Literal[
    "int",
    "long",
    "float",
    "double",
    "bool",
    "string",
    "list[int]",
    "list[long]",
    "list[float]",
    "list[double]",
    "list[bool]",
    "list[string]",
    "list[list[int]]",
    "list[list[string]]",
]


class ExecutionMode(str, Enum):
    STDIO = "stdio"
    FUNCTION = "function"


class ComparisonMode(str, Enum):
    EXACT = "exact"
    JSON = "json"
    TOKENS = "tokens"
    FLOAT = "float"


class ParameterSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=64, pattern=r"^[A-Za-z_][A-Za-z0-9_]*$")
    type: SupportedParamType


class ProblemMetadata(BaseModel):
    """Structured problem specification used to generate language-specific harnesses."""

    model_config = ConfigDict(extra="forbid")

    id: Optional[str] = Field(default=None, max_length=128)
    title: Optional[str] = Field(default=None, max_length=256)
    execution_mode: ExecutionMode = ExecutionMode.FUNCTION
    function_name: Optional[str] = Field(
        default=None,
        min_length=1,
        max_length=64,
        pattern=r"^[A-Za-z_][A-Za-z0-9_]*$",
        description="Target function/method name in user code (required for function mode)",
    )
    class_name: Optional[str] = Field(
        default="Solution",
        min_length=1,
        max_length=64,
        pattern=r"^[A-Za-z_][A-Za-z0-9_]*$",
        description="Class name for Java (and C++/Python/PHP/Ruby/JS class wrapper)",
    )
    call_style: Literal["function", "method"] = Field(
        default="function",
        description="Structured invocation style for C++ ('function' for free function, 'method' for class_name method).",
    )
    parameters: list[ParameterSpec] = Field(default_factory=list)
    return_type: Optional[SupportedParamType] = None
    required_imports: list[str] = Field(default_factory=list)
    comparison_mode: ComparisonMode = ComparisonMode.EXACT
    float_tolerance: float = Field(default=1e-6, gt=0, le=1e-1)
    ignore_trailing_whitespace: bool = True
    case_sensitive: bool = True
    unordered_list_comparison: bool = False

    @model_validator(mode="after")
    def validate_mode_requirements(self) -> "ProblemMetadata":
        if self.execution_mode == ExecutionMode.FUNCTION:
            if not self.function_name:
                raise ValueError("function_name is required when execution_mode is 'function'")
            if self.return_type is None:
                raise ValueError("return_type is required when execution_mode is 'function'")
            if self.comparison_mode == ComparisonMode.EXACT:
                self.comparison_mode = ComparisonMode.JSON
        return self


class TestCaseInput(BaseModel):
    __test__ = False
    model_config = ConfigDict(extra="forbid")

    id: Optional[str] = Field(default=None, max_length=64)
    # Function mode: positional argument values matching problem.parameters
    inputs: Optional[list[Any]] = None
    # STDIO mode: raw stdin text
    stdin: str = ""
    # Expected value (JSON-typed value for function mode, or string for stdio mode)
    expected_output: Any
    is_hidden: bool = False
    description: Optional[str] = Field(default=None, max_length=256)


class RunTestsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str = Field(..., min_length=1, max_length=64)
    source_code: str = Field(..., min_length=1)
    problem: ProblemMetadata
    test_cases: list[TestCaseInput] = Field(..., min_length=1)
    isolate_test_cases: bool = Field(
        default=False,
        description="If true, executes each test case in its own Judge0 submission for per-case TLE/MLE/SIGSEGV isolation.",
    )
    include_hidden_details: bool = Field(
        default=False,
        description="If false, hides inputs/expected/actual values for hidden test cases while still reporting pass/fail.",
    )
    limits: Optional[ExecutionLimits] = None
    max_wait_seconds: Optional[float] = Field(default=None, gt=0, le=120)

    @field_validator("source_code")
    @classmethod
    def validate_source_code(cls, value: str) -> str:
        if not value or not value.strip():
            raise ValueError("source_code must not be empty or whitespace-only")
        return value

    @model_validator(mode="after")
    def validate_test_cases_match_mode(self) -> "RunTestsRequest":
        if self.problem.execution_mode == ExecutionMode.FUNCTION:
            expected_arity = len(self.problem.parameters)
            for idx, tc in enumerate(self.test_cases, start=1):
                if tc.inputs is None:
                    raise ValueError(
                        f"Test case #{idx} must provide 'inputs' when execution_mode is 'function'"
                    )
                if len(tc.inputs) != expected_arity:
                    raise ValueError(
                        f"Test case #{idx} expected {expected_arity} inputs, got {len(tc.inputs)}"
                    )
        return self


class TestCaseResult(BaseModel):
    index: int
    id: Optional[str] = None
    is_hidden: bool = False
    passed: bool
    status: ExecutionStatus
    input: Optional[Any] = None
    expected_output: Optional[Any] = None
    actual_output: Optional[Any] = None
    stdout: Optional[str] = None
    stderr: Optional[str] = None
    compile_output: Optional[str] = None
    error_message: Optional[str] = None
    time_seconds: Optional[float] = None
    memory_kb: Optional[int] = None
    diagnostics: list[DiagnosticItem] = Field(default_factory=list)


class RunTestsResponse(BaseModel):
    language: str
    language_id: int
    language_name: Optional[str] = None
    execution_mode: ExecutionMode
    status: ExecutionStatus
    all_passed: bool
    total_tests: int
    passed_count: int
    failed_count: int
    public_passed_count: int
    public_total_count: int
    hidden_passed_count: int
    hidden_total_count: int
    compile_output: Optional[str] = None
    stderr: Optional[str] = None
    diagnostics: list[DiagnosticItem] = Field(default_factory=list)
    total_time_seconds: Optional[float] = None
    max_memory_kb: Optional[int] = None
    results: list[TestCaseResult] = Field(default_factory=list)
    submission_tokens: list[str] = Field(default_factory=list)
