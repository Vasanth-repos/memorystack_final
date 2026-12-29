"""Template-based, structured-metadata harness generator for all 8 languages.

NO regex parsing of user source code is performed. Every harness is generated
strictly from ProblemMetadata (function_name, class_name, parameters, return_type,
required_imports) and typed JSON test case inputs.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from app.schemas.problem import ParameterSpec, ProblemMetadata, TestCaseInput

RESULT_START_MARKER = "__MS_RESULT_START__"
RESULT_END_MARKER = "__MS_RESULT_END__"


class HarnessGenerationError(Exception):
    """Raised when a harness cannot be constructed for the given metadata/language."""


@dataclass(frozen=True)
class GeneratedHarness:
    language: str
    source_code: str
    stdin: str = ""


def _json_escape_str(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def _c_escape_str(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def _assert_type_value(value: Any, typ: str, context: str) -> None:
    if typ in ("int", "long"):
        if isinstance(value, bool) or not isinstance(value, int):
            raise HarnessGenerationError(f"{context}: expected integer for type '{typ}', got {type(value).__name__}")
    elif typ in ("float", "double"):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise HarnessGenerationError(f"{context}: expected number for type '{typ}', got {type(value).__name__}")
    elif typ == "bool":
        if not isinstance(value, bool):
            raise HarnessGenerationError(f"{context}: expected boolean for type 'bool', got {type(value).__name__}")
    elif typ == "string":
        if not isinstance(value, str):
            raise HarnessGenerationError(f"{context}: expected string for type 'string', got {type(value).__name__}")
    elif typ.startswith("list[") and typ.endswith("]"):
        inner = typ[5:-1]
        if not isinstance(value, list):
            raise HarnessGenerationError(f"{context}: expected list for type '{typ}', got {type(value).__name__}")
        for idx, item in enumerate(value):
            _assert_type_value(item, inner, f"{context}[{idx}]")
    else:
        raise HarnessGenerationError(f"{context}: unsupported parameter/return type '{typ}'")


def validate_test_inputs(problem: ProblemMetadata, test_cases: list[TestCaseInput]) -> None:
    for tc_idx, tc in enumerate(test_cases, start=1):
        assert tc.inputs is not None
        for param, val in zip(problem.parameters, tc.inputs):
            _assert_type_value(val, param.type, f"test_case[{tc_idx}].{param.name}")


def generate_harness(
    language_key: str,
    user_code: str,
    problem: ProblemMetadata,
    test_cases: list[TestCaseInput],
) -> GeneratedHarness:
    """Generate a self-contained runnable source file for the requested language."""
    if not problem.function_name or not problem.return_type:
        raise HarnessGenerationError("function_name and return_type are required for function-mode harnesses.")
    validate_test_inputs(problem, test_cases)

    builders = {
        "python3": _build_python_harness,
        "javascript": _build_javascript_harness,
        "cpp": _build_cpp_harness,
        "java": _build_java_harness,
        "php": _build_php_harness,
        "ruby": _build_ruby_harness,
        "c": _build_c_harness,
        "go": _build_go_harness,
    }
    builder = builders.get(language_key)
    if builder is None:
        raise HarnessGenerationError(f"Function-based harness is not supported for language '{language_key}'.")

    return builder(user_code, problem, test_cases)


# ---------------------------------------------------------------------------
# Python 3
# ---------------------------------------------------------------------------
def _build_python_harness(
    user_code: str, problem: ProblemMetadata, test_cases: list[TestCaseInput]
) -> GeneratedHarness:
    imports = "\n".join(problem.required_imports)
    cases_payload = json.dumps(
        [{"index": i + 1, "inputs": tc.inputs} for i, tc in enumerate(test_cases)],
        ensure_ascii=False,
    )
    fn = problem.function_name
    cls_name = problem.class_name or "Solution"
    source = f"""from __future__ import annotations
import json as _ms_json
import traceback as _ms_traceback
from typing import Any, Dict, List, Optional, Set, Tuple
{imports}

{user_code}

def _ms_run_harness() -> None:
    _cases = _ms_json.loads({json.dumps(cases_payload)})
    _fn = globals().get({json.dumps(fn)})
    if _fn is None:
        _cls = globals().get({json.dumps(cls_name)})
        if _cls is not None:
            _inst = _cls()
            _fn = getattr(_inst, {json.dumps(fn)}, None)
    if _fn is None:
        raise RuntimeError(f"Function '{fn}' (or '{cls_name}.{fn}') was not found.")
    for _case in _cases:
        try:
            _res = _fn(*_case["inputs"])
            _payload = {{"index": _case["index"], "ok": True, "result": _res}}
        except Exception as _exc:
            _payload = {{
                "index": _case["index"],
                "ok": False,
                "error": f"{{type(_exc).__name__}}: {{_exc}}",
                "traceback": _ms_traceback.format_exc(),
            }}
        print({json.dumps(RESULT_START_MARKER)} + _ms_json.dumps(_payload) + {json.dumps(RESULT_END_MARKER)}, flush=True)

if __name__ == "__main__":
    _ms_run_harness()
"""
    return GeneratedHarness(language="python3", source_code=source)


# ---------------------------------------------------------------------------
# JavaScript (Node.js)
# ---------------------------------------------------------------------------
def _build_javascript_harness(
    user_code: str, problem: ProblemMetadata, test_cases: list[TestCaseInput]
) -> GeneratedHarness:
    imports = "\n".join(problem.required_imports)
    cases_payload = json.dumps(
        [{"index": i + 1, "inputs": tc.inputs} for i, tc in enumerate(test_cases)],
        ensure_ascii=False,
    )
    fn = problem.function_name
    cls_name = problem.class_name or "Solution"
    source = f"""{imports}
{user_code}

(function _msRunHarness() {{
  const _cases = JSON.parse({json.dumps(cases_payload)});
  let _fn = null;
  if (typeof {fn} === "function") {{
    _fn = {fn};
  }} else if (typeof {cls_name} === "function") {{
    const _inst = new {cls_name}();
    if (typeof _inst[{json.dumps(fn)}] === "function") {{
      _fn = _inst[{json.dumps(fn)}].bind(_inst);
    }}
  }}
  if (typeof _fn !== "function") {{
    throw new Error("Function '{fn}' (or '{cls_name}.{fn}') was not found.");
  }}
  for (const _case of _cases) {{
    let _payload;
    try {{
      const _res = _fn(..._case.inputs);
      _payload = {{ index: _case.index, ok: true, result: _res === undefined ? null : _res }};
    }} catch (_err) {{
      _payload = {{
        index: _case.index,
        ok: false,
        error: _err && _err.stack ? String(_err.stack) : String(_err),
      }};
    }}
    console.log({json.dumps(RESULT_START_MARKER)} + JSON.stringify(_payload) + {json.dumps(RESULT_END_MARKER)});
  }}
}})();
"""
    return GeneratedHarness(language="javascript", source_code=source)


# ---------------------------------------------------------------------------
# C++ (GCC)
# ---------------------------------------------------------------------------
_CPP_TYPES = {
    "int": "int",
    "long": "long long",
    "float": "float",
    "double": "double",
    "bool": "bool",
    "string": "std::string",
    "list[int]": "std::vector<int>",
    "list[long]": "std::vector<long long>",
    "list[float]": "std::vector<float>",
    "list[double]": "std::vector<double>",
    "list[bool]": "std::vector<bool>",
    "list[string]": "std::vector<std::string>",
    "list[list[int]]": "std::vector<std::vector<int>>",
    "list[list[string]]": "std::vector<std::vector<std::string>>",
}


def _cpp_literal(value: Any, typ: str) -> str:
    if typ in ("int",):
        return str(int(value))
    if typ == "long":
        return f"{int(value)}LL"
    if typ == "float":
        return f"{float(value)}f"
    if typ == "double":
        return repr(float(value))
    if typ == "bool":
        return "true" if value else "false"
    if typ == "string":
        return f"std::string({_json_escape_str(value)})"
    if typ.startswith("list[") and typ.endswith("]"):
        inner = typ[5:-1]
        elems = ", ".join(_cpp_literal(v, inner) for v in value)
        return f"{_CPP_TYPES[typ]}{{{elems}}}"
    raise HarnessGenerationError(f"Unsupported C++ type: {typ}")


def _build_cpp_harness(
    user_code: str, problem: ProblemMetadata, test_cases: list[TestCaseInput]
) -> GeneratedHarness:
    imports = "\n".join(problem.required_imports)
    fn = problem.function_name
    cls_name = problem.class_name or "Solution"
    use_method = problem.call_style == "method"
    ret_type = problem.return_type or "int"
    call_blocks: list[str] = []

    for idx, tc in enumerate(test_cases, start=1):
        assert tc.inputs is not None
        decls = []
        arg_names = []
        for p_idx, (param, val) in enumerate(zip(problem.parameters, tc.inputs)):
            var_name = f"_a{idx}_{p_idx}"
            decls.append(f"        {_CPP_TYPES[param.type]} {var_name} = {_cpp_literal(val, param.type)};")
            arg_names.append(var_name)
        args_str = ", ".join(arg_names)
        call_expr = f"_ms_sol.{fn}({args_str})" if use_method else f"{fn}({args_str})"
        block = f"""    try {{
{chr(10).join(decls)}
        auto _res = {call_expr};
        std::cout << "{RESULT_START_MARKER}{{\\"index\\":{idx},\\"ok\\":true,\\"result\\":" << _ms_to_json(_res) << "}}{RESULT_END_MARKER}\\n";
    }} catch (const std::exception& _e) {{
        std::cout << "{RESULT_START_MARKER}{{\\"index\\":{idx},\\"ok\\":false,\\"error\\":" << _ms_to_json(std::string(_e.what())) << "}}{RESULT_END_MARKER}\\n";
    }} catch (...) {{
        std::cout << "{RESULT_START_MARKER}{{\\"index\\":{idx},\\"ok\\":false,\\"error\\":\\"Unknown C++ exception\\"}}{RESULT_END_MARKER}\\n";
    }}"""
        call_blocks.append(block)

    _ = ret_type  # validated above
    source = f"""#include <algorithm>
#include <climits>
#include <cmath>
#include <exception>
#include <iomanip>
#include <iostream>
#include <limits>
#include <map>
#include <queue>
#include <set>
#include <sstream>
#include <stack>
#include <string>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>
{imports}

{user_code}

namespace {{
std::string _ms_escape(const std::string& s) {{
    std::ostringstream oss;
    oss << '"';
    for (unsigned char c : s) {{
        switch (c) {{
            case '"': oss << "\\\\\\""; break;
            case '\\\\': oss << "\\\\\\\\"; break;
            case '\\b': oss << "\\\\b"; break;
            case '\\f': oss << "\\\\f"; break;
            case '\\n': oss << "\\\\n"; break;
            case '\\r': oss << "\\\\r"; break;
            case '\\t': oss << "\\\\t"; break;
            default:
                if (c < 0x20) {{
                    oss << "\\\\u" << std::hex << std::setw(4) << std::setfill('0') << static_cast<int>(c);
                }} else {{
                    oss << c;
                }}
        }}
    }}
    oss << '"';
    return oss.str();
}}
std::string _ms_to_json(int v) {{ return std::to_string(v); }}
std::string _ms_to_json(long long v) {{ return std::to_string(v); }}
std::string _ms_to_json(bool v) {{ return v ? "true" : "false"; }}
std::string _ms_to_json(float v) {{
    std::ostringstream oss;
    oss << std::setprecision(std::numeric_limits<float>::max_digits10) << v;
    return oss.str();
}}
std::string _ms_to_json(double v) {{
    std::ostringstream oss;
    oss << std::setprecision(std::numeric_limits<double>::max_digits10) << v;
    return oss.str();
}}
std::string _ms_to_json(const std::string& v) {{ return _ms_escape(v); }}
template <typename T>
std::string _ms_to_json(const std::vector<T>& vec) {{
    std::ostringstream oss;
    oss << '[';
    for (std::size_t i = 0; i < vec.size(); ++i) {{
        if (i > 0) oss << ',';
        oss << _ms_to_json(vec[i]);
    }}
    oss << ']';
    return oss.str();
}}
std::string _ms_to_json(const std::vector<bool>& vec) {{
    std::ostringstream oss;
    oss << '[';
    for (std::size_t i = 0; i < vec.size(); ++i) {{
        if (i > 0) oss << ',';
        oss << (vec[i] ? "true" : "false");
    }}
    oss << ']';
    return oss.str();
}}
}} // namespace

int main() {{
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
{f"    {cls_name} _ms_sol;" if use_method else ""}
{chr(10).join(call_blocks)}
    return 0;
}}
"""
    return GeneratedHarness(language="cpp", source_code=source)


# ---------------------------------------------------------------------------
# Java (OpenJDK) - expects `class Solution` (or problem.class_name)
# ---------------------------------------------------------------------------
_JAVA_TYPES = {
    "int": "int",
    "long": "long",
    "float": "float",
    "double": "double",
    "bool": "boolean",
    "string": "String",
    "list[int]": "int[]",
    "list[long]": "long[]",
    "list[float]": "float[]",
    "list[double]": "double[]",
    "list[bool]": "boolean[]",
    "list[string]": "String[]",
    "list[list[int]]": "int[][]",
    "list[list[string]]": "String[][]",
}


def _java_literal(value: Any, typ: str) -> str:
    if typ == "int":
        return str(int(value))
    if typ == "long":
        return f"{int(value)}L"
    if typ == "float":
        return f"{float(value)}f"
    if typ == "double":
        return repr(float(value))
    if typ == "bool":
        return "true" if value else "false"
    if typ == "string":
        return _json_escape_str(value)
    if typ.startswith("list[") and typ.endswith("]"):
        inner = typ[5:-1]
        elems = ", ".join(_java_literal(v, inner) for v in value)
        return f"new {_JAVA_TYPES[typ]}{{ {elems} }}"
    raise HarnessGenerationError(f"Unsupported Java type: {typ}")


def _build_java_harness(
    user_code: str, problem: ProblemMetadata, test_cases: list[TestCaseInput]
) -> GeneratedHarness:
    imports = "\n".join(problem.required_imports)
    fn = problem.function_name
    cls_name = problem.class_name or "Solution"
    blocks: list[str] = []

    for idx, tc in enumerate(test_cases, start=1):
        assert tc.inputs is not None
        decls = []
        args = []
        for p_idx, (param, val) in enumerate(zip(problem.parameters, tc.inputs)):
            var = f"_a{idx}_{p_idx}"
            decls.append(f"            {_JAVA_TYPES[param.type]} {var} = {_java_literal(val, param.type)};")
            args.append(var)
        blocks.append(
            f"""        try {{
{chr(10).join(decls)}
            Object _res = _sol.{fn}({", ".join(args)});
            System.out.println("{RESULT_START_MARKER}{{\\"index\\":{idx},\\"ok\\":true,\\"result\\":" + _msToJson(_res) + "}}{RESULT_END_MARKER}");
        }} catch (Throwable _t) {{
            String _msg = _t.getClass().getSimpleName() + ": " + (_t.getMessage() == null ? "" : _t.getMessage());
            System.out.println("{RESULT_START_MARKER}{{\\"index\\":{idx},\\"ok\\":false,\\"error\\":" + _msEscape(_msg) + "}}{RESULT_END_MARKER}");
        }}"""
        )

    source = f"""import java.util.*;
import java.math.*;
{imports}

{user_code}

public class Main {{
    private static String _msEscape(String s) {{
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder();
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {{
            char c = s.charAt(i);
            switch (c) {{
                case '"': sb.append("\\\\\\""); break;
                case '\\\\': sb.append("\\\\\\\\"); break;
                case '\\b': sb.append("\\\\b"); break;
                case '\\f': sb.append("\\\\f"); break;
                case '\\n': sb.append("\\\\n"); break;
                case '\\r': sb.append("\\\\r"); break;
                case '\\t': sb.append("\\\\t"); break;
                default:
                    if (c < 0x20) sb.append(String.format("\\\\u%04x", (int) c));
                    else sb.append(c);
            }}
        }}
        sb.append('"');
        return sb.toString();
    }}
    private static String _msToJson(int v) {{ return String.valueOf(v); }}
    private static String _msToJson(long v) {{ return String.valueOf(v); }}
    private static String _msToJson(float v) {{ return String.valueOf(v); }}
    private static String _msToJson(double v) {{ return String.valueOf(v); }}
    private static String _msToJson(boolean v) {{ return v ? "true" : "false"; }}
    private static String _msToJson(String v) {{ return _msEscape(v); }}
    private static String _msToJson(int[] arr) {{
        if (arr == null) return "null";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {{ if (i > 0) sb.append(','); sb.append(arr[i]); }}
        return sb.append(']').toString();
    }}
    private static String _msToJson(long[] arr) {{
        if (arr == null) return "null";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {{ if (i > 0) sb.append(','); sb.append(arr[i]); }}
        return sb.append(']').toString();
    }}
    private static String _msToJson(float[] arr) {{
        if (arr == null) return "null";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {{ if (i > 0) sb.append(','); sb.append(arr[i]); }}
        return sb.append(']').toString();
    }}
    private static String _msToJson(double[] arr) {{
        if (arr == null) return "null";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {{ if (i > 0) sb.append(','); sb.append(arr[i]); }}
        return sb.append(']').toString();
    }}
    private static String _msToJson(boolean[] arr) {{
        if (arr == null) return "null";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {{ if (i > 0) sb.append(','); sb.append(arr[i] ? "true" : "false"); }}
        return sb.append(']').toString();
    }}
    private static String _msToJson(String[] arr) {{
        if (arr == null) return "null";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {{ if (i > 0) sb.append(','); sb.append(_msEscape(arr[i])); }}
        return sb.append(']').toString();
    }}
    private static String _msToJson(int[][] arr) {{
        if (arr == null) return "null";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {{ if (i > 0) sb.append(','); sb.append(_msToJson(arr[i])); }}
        return sb.append(']').toString();
    }}
    private static String _msToJson(String[][] arr) {{
        if (arr == null) return "null";
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < arr.length; i++) {{ if (i > 0) sb.append(','); sb.append(_msToJson(arr[i])); }}
        return sb.append(']').toString();
    }}
    private static String _msToJson(Object v) {{
        if (v == null) return "null";
        if (v instanceof Integer) return String.valueOf((Integer) v);
        if (v instanceof Long) return String.valueOf((Long) v);
        if (v instanceof Float) return String.valueOf((Float) v);
        if (v instanceof Double) return String.valueOf((Double) v);
        if (v instanceof Boolean) return ((Boolean) v) ? "true" : "false";
        if (v instanceof String) return _msEscape((String) v);
        if (v instanceof int[]) return _msToJson((int[]) v);
        if (v instanceof long[]) return _msToJson((long[]) v);
        if (v instanceof float[]) return _msToJson((float[]) v);
        if (v instanceof double[]) return _msToJson((double[]) v);
        if (v instanceof boolean[]) return _msToJson((boolean[]) v);
        if (v instanceof String[]) return _msToJson((String[]) v);
        if (v instanceof int[][]) return _msToJson((int[][]) v);
        if (v instanceof String[][]) return _msToJson((String[][]) v);
        if (v instanceof Collection<?>) {{
            StringBuilder sb = new StringBuilder("[");
            boolean first = true;
            for (Object item : (Collection<?>) v) {{
                if (!first) sb.append(',');
                first = false;
                sb.append(_msToJson(item));
            }}
            return sb.append(']').toString();
        }}
        return _msEscape(String.valueOf(v));
    }}

    public static void main(String[] args) {{
        {cls_name} _sol = new {cls_name}();
{chr(10).join(blocks)}
    }}
}}
"""
    return GeneratedHarness(language="java", source_code=source)


# ---------------------------------------------------------------------------
# PHP
# ---------------------------------------------------------------------------
def _build_php_harness(
    user_code: str, problem: ProblemMetadata, test_cases: list[TestCaseInput]
) -> GeneratedHarness:
    cleaned_user = user_code.lstrip()
    if cleaned_user.startswith("<?php"):
        cleaned_user = cleaned_user[5:]
    if cleaned_user.rstrip().endswith("?>"):
        cleaned_user = cleaned_user.rstrip()[:-2]

    imports = "\n".join(problem.required_imports)
    cases_payload = json.dumps(
        [{"index": i + 1, "inputs": tc.inputs} for i, tc in enumerate(test_cases)],
        ensure_ascii=False,
    )
    fn = problem.function_name
    cls_name = problem.class_name or "Solution"
    source = f"""<?php
{imports}
{cleaned_user}

(function() {{
    $_cases = json_decode({json.dumps(cases_payload)}, true);
    $_fn = {json.dumps(fn)};
    $_cls = {json.dumps(cls_name)};
    $_callable = null;
    if (function_exists($_fn)) {{
        $_callable = $_fn;
    }} elseif (class_exists($_cls)) {{
        $_inst = new $_cls();
        if (method_exists($_inst, $_fn)) {{
            $_callable = [$_inst, $_fn];
        }}
    }}
    if ($_callable === null) {{
        fwrite(STDERR, "Function '{fn}' (or '{cls_name}::{fn}') was not found.\\n");
        exit(1);
    }}
    foreach ($_cases as $_case) {{
        try {{
            $_res = call_user_func_array($_callable, $_case['inputs']);
            $_payload = ['index' => $_case['index'], 'ok' => true, 'result' => $_res];
        }} catch (Throwable $_e) {{
            $_payload = ['index' => $_case['index'], 'ok' => false, 'error' => get_class($_e) . ': ' . $_e->getMessage()];
        }}
        echo {json.dumps(RESULT_START_MARKER)} . json_encode($_payload) . {json.dumps(RESULT_END_MARKER)} . "\\n";
    }}
}})();
"""
    return GeneratedHarness(language="php", source_code=source)


# ---------------------------------------------------------------------------
# Ruby
# ---------------------------------------------------------------------------
def _build_ruby_harness(
    user_code: str, problem: ProblemMetadata, test_cases: list[TestCaseInput]
) -> GeneratedHarness:
    imports = "\n".join(problem.required_imports)
    cases_payload = json.dumps(
        [{"index": i + 1, "inputs": tc.inputs} for i, tc in enumerate(test_cases)],
        ensure_ascii=False,
    )
    fn = problem.function_name
    cls_name = problem.class_name or "Solution"
    source = f"""require 'json'
{imports}

{user_code}

_ms_cases = JSON.parse({json.dumps(cases_payload)})
_ms_fn = :{fn}
_ms_target = nil
if respond_to?(_ms_fn, true)
  _ms_target = method(_ms_fn)
elsif Object.const_defined?({json.dumps(cls_name)})
  _ms_inst = Object.const_get({json.dumps(cls_name)}).new
  _ms_target = _ms_inst.method(_ms_fn) if _ms_inst.respond_to?(_ms_fn)
end
raise "Function '{fn}' (or '{cls_name}#{fn}') was not found." if _ms_target.nil?

_ms_cases.each do |_case|
  begin
    _res = _ms_target.call(*_case['inputs'])
    _payload = {{ 'index' => _case['index'], 'ok' => true, 'result' => _res }}
  rescue StandardError => _e
    _payload = {{ 'index' => _case['index'], 'ok' => false, 'error' => "#{{_e.class}}: #{{_e.message}}" }}
  end
  puts {json.dumps(RESULT_START_MARKER)} + JSON.generate(_payload) + {json.dumps(RESULT_END_MARKER)}
  $stdout.flush
end
"""
    return GeneratedHarness(language="ruby", source_code=source)


# ---------------------------------------------------------------------------
# C (GCC)
# Standard LeetCode C convention:
#   - scalar params passed directly (int, long long, float, double, bool, const char*)
#   - list[T] param passed as (T* name, int nameSize)
#   - list[list[T]] param passed as (T** name, int nameSize, int* nameColSize)
#   - list[T] return type takes trailing (int* returnSize) out-parameter
# ---------------------------------------------------------------------------
_C_SCALAR_TYPES = {
    "int": "int",
    "long": "long long",
    "float": "float",
    "double": "double",
    "bool": "bool",
    "string": "const char*",
}


def _c_scalar_literal(value: Any, typ: str) -> str:
    if typ == "int":
        return str(int(value))
    if typ == "long":
        return f"{int(value)}LL"
    if typ == "float":
        return f"{float(value)}f"
    if typ == "double":
        return repr(float(value))
    if typ == "bool":
        return "true" if value else "false"
    if typ == "string":
        return _c_escape_str(value)
    raise HarnessGenerationError(f"Unsupported C scalar type: {typ}")


def _build_c_harness(
    user_code: str, problem: ProblemMetadata, test_cases: list[TestCaseInput]
) -> GeneratedHarness:
    imports = "\n".join(problem.required_imports)
    fn = problem.function_name
    ret_type = problem.return_type or "int"
    blocks: list[str] = []

    for idx, tc in enumerate(test_cases, start=1):
        assert tc.inputs is not None
        decls: list[str] = []
        call_args: list[str] = []
        for p_idx, (param, val) in enumerate(zip(problem.parameters, tc.inputs)):
            base = f"_a{idx}_{p_idx}"
            pt = param.type
            if pt in _C_SCALAR_TYPES:
                decls.append(f"        {_C_SCALAR_TYPES[pt]} {base} = {_c_scalar_literal(val, pt)};")
                call_args.append(base)
            elif pt.startswith("list[list[") and pt.endswith("]]"):
                inner = pt[10:-2]
                c_inner = _C_SCALAR_TYPES.get(inner)
                if not c_inner:
                    raise HarnessGenerationError(f"Unsupported C parameter type: {pt}")
                row_names = []
                col_sizes = []
                for r_idx, row in enumerate(val):
                    rname = f"{base}_r{r_idx}"
                    elems = ", ".join(_c_scalar_literal(x, inner) for x in row)
                    if elems:
                        decls.append(f"        {c_inner} {rname}[] = {{{elems}}};")
                        row_names.append(rname)
                    else:
                        row_names.append("NULL")
                    col_sizes.append(str(len(row)))
                if val:
                    decls.append(f"        {c_inner}* {base}[] = {{{', '.join(row_names)}}};")
                    decls.append(f"        int {base}_cols[] = {{{', '.join(col_sizes)}}};")
                    call_args.extend([base, str(len(val)), f"{base}_cols"])
                else:
                    call_args.extend(["NULL", "0", "NULL"])
            elif pt.startswith("list[") and pt.endswith("]"):
                inner = pt[5:-1]
                c_inner = _C_SCALAR_TYPES.get(inner)
                if not c_inner:
                    raise HarnessGenerationError(f"Unsupported C parameter type: {pt}")
                if val:
                    elems = ", ".join(_c_scalar_literal(x, inner) for x in val)
                    decls.append(f"        {c_inner} {base}[] = {{{elems}}};")
                    call_args.extend([base, str(len(val))])
                else:
                    call_args.extend(["NULL", "0"])
            else:
                raise HarnessGenerationError(f"Unsupported C parameter type: {pt}")

        if ret_type in ("int", "long", "float", "double", "bool", "string"):
            call_stmt = f"        {_C_SCALAR_TYPES[ret_type]} _res = {fn}({', '.join(call_args)});"
            print_stmt = _c_print_scalar_stmt(ret_type, "_res")
            cleanup = ""
        elif ret_type in ("list[int]", "list[long]", "list[float]", "list[double]", "list[bool]", "list[string]"):
            inner = ret_type[5:-1]
            c_inner = _C_SCALAR_TYPES[inner]
            decls.append(f"        int _retSize{idx} = 0;")
            call_args.append(f"&_retSize{idx}")
            call_stmt = f"        {c_inner}* _res = {fn}({', '.join(call_args)});"
            print_stmt = _c_print_array_stmt(inner, "_res", f"_retSize{idx}")
            cleanup = "        if (_res) free(_res);"
        elif ret_type in ("list[list[int]]", "list[list[string]]"):
            inner = ret_type[10:-2]
            c_inner = _C_SCALAR_TYPES[inner]
            decls.append(f"        int _retSize{idx} = 0;")
            decls.append(f"        int* _retColSizes{idx} = NULL;")
            call_args.extend([f"&_retSize{idx}", f"&_retColSizes{idx}"])
            call_stmt = f"        {c_inner}** _res = {fn}({', '.join(call_args)});"
            row_elem_print = _c_print_scalar_stmt(inner, "_res[_r][_c]").strip()
            print_stmt = f"""        putchar('[');
        for (int _r = 0; _r < _retSize{idx}; ++_r) {{
            if (_r > 0) putchar(',');
            int _cols = _retColSizes{idx} ? _retColSizes{idx}[_r] : 0;
            putchar('[');
            for (int _c = 0; _c < _cols; ++_c) {{
                if (_c > 0) putchar(',');
                {row_elem_print}
            }}
            putchar(']');
        }}
        putchar(']');"""
            cleanup = f"""        if (_res) {{
            for (int _r = 0; _r < _retSize{idx}; ++_r) {{ if (_res[_r]) free(_res[_r]); }}
            free(_res);
        }}
        if (_retColSizes{idx}) free(_retColSizes{idx});"""
        else:
            raise HarnessGenerationError(
                f"C harness currently supports scalar, 1D, and 2D list return types, got '{ret_type}'."
            )

        blocks.append(
            f"""    {{
{chr(10).join(decls)}
{call_stmt}
        printf("{RESULT_START_MARKER}{{\\"index\\":{idx},\\"ok\\":true,\\"result\\":");
{print_stmt}
        printf("}}{RESULT_END_MARKER}\\n");
        fflush(stdout);
{cleanup}
    }}"""
        )

    source = f"""#include <limits.h>
#include <math.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
{imports}

{user_code}

static void _ms_print_json_string(const char* s) {{
    if (!s) {{ printf("null"); return; }}
    putchar('"');
    for (const unsigned char* p = (const unsigned char*)s; *p; ++p) {{
        switch (*p) {{
            case '"': printf("\\\\\\""); break;
            case '\\\\': printf("\\\\\\\\"); break;
            case '\\b': printf("\\\\b"); break;
            case '\\f': printf("\\\\f"); break;
            case '\\n': printf("\\\\n"); break;
            case '\\r': printf("\\\\r"); break;
            case '\\t': printf("\\\\t"); break;
            default:
                if (*p < 0x20) printf("\\\\u%04x", *p);
                else putchar(*p);
        }}
    }}
    putchar('"');
}}

int main(void) {{
{chr(10).join(blocks)}
    return 0;
}}
"""
    return GeneratedHarness(language="c", source_code=source)


def _c_print_scalar_stmt(typ: str, var: str) -> str:
    if typ == "int":
        return f'        printf("%d", {var});'
    if typ == "long":
        return f'        printf("%lld", {var});'
    if typ == "float":
        return f'        printf("%.9g", {var});'
    if typ == "double":
        return f'        printf("%.17g", {var});'
    if typ == "bool":
        return f'        printf("%s", {var} ? "true" : "false");'
    if typ == "string":
        return f"        _ms_print_json_string({var});"
    raise HarnessGenerationError(f"Unsupported C return type: {typ}")


def _c_print_array_stmt(inner: str, var: str, size_var: str) -> str:
    elem_print = _c_print_scalar_stmt(inner, f"{var}[_i]").strip()
    return f"""        putchar('[');
        for (int _i = 0; _i < {size_var}; ++_i) {{
            if (_i > 0) putchar(',');
            {elem_print}
        }}
        putchar(']');"""


# ---------------------------------------------------------------------------
# Go
# ---------------------------------------------------------------------------
_GO_TYPES = {
    "int": "int",
    "long": "int64",
    "float": "float32",
    "double": "float64",
    "bool": "bool",
    "string": "string",
    "list[int]": "[]int",
    "list[long]": "[]int64",
    "list[float]": "[]float32",
    "list[double]": "[]float64",
    "list[bool]": "[]bool",
    "list[string]": "[]string",
    "list[list[int]]": "[][]int",
    "list[list[string]]": "[][]string",
}


def _go_literal(value: Any, typ: str) -> str:
    if typ == "int":
        return str(int(value))
    if typ == "long":
        return f"int64({int(value)})"
    if typ == "float":
        return f"float32({repr(float(value))})"
    if typ == "double":
        return f"float64({repr(float(value))})"
    if typ == "bool":
        return "true" if value else "false"
    if typ == "string":
        return _json_escape_str(value)
    if typ.startswith("list[") and typ.endswith("]"):
        inner = typ[5:-1]
        elems = ", ".join(_go_literal(v, inner) for v in value)
        return f"{_GO_TYPES[typ]}{{{elems}}}"
    raise HarnessGenerationError(f"Unsupported Go type: {typ}")


def _build_go_harness(
    user_code: str, problem: ProblemMetadata, test_cases: list[TestCaseInput]
) -> GeneratedHarness:
    fn = problem.function_name
    extra_imports = "\n".join(f'    "{imp}"' if not imp.startswith('"') else f"    {imp}" for imp in problem.required_imports)
    blocks: list[str] = []

    for idx, tc in enumerate(test_cases, start=1):
        assert tc.inputs is not None
        decls = []
        args = []
        for p_idx, (param, val) in enumerate(zip(problem.parameters, tc.inputs)):
            var = f"_a{idx}_{p_idx}"
            decls.append(f"            {var} := {_go_literal(val, param.type)}")
            args.append(var)
        blocks.append(
            f"""        func() {{
            defer func() {{
                if _r := recover(); _r != nil {{
                    _b, _ := _msJSON.Marshal(map[string]interface{{}}{{"index": {idx}, "ok": false, "error": _msFmt.Sprint(_r)}})
                    _msFmt.Println("{RESULT_START_MARKER}" + string(_b) + "{RESULT_END_MARKER}")
                }}
            }}()
{chr(10).join(decls)}
            _res := {fn}({", ".join(args)})
            _b, _ := _msJSON.Marshal(map[string]interface{{}}{{"index": {idx}, "ok": true, "result": _res}})
            _msFmt.Println("{RESULT_START_MARKER}" + string(_b) + "{RESULT_END_MARKER}")
        }}()"""
        )

    # Note: User supplies function definition(s) only (no duplicate `package main` or `func main`).
    # We intentionally do NOT strip/rewrite arbitrary Go syntax with regexes.
    source = f"""package main

import (
    _msJSON "encoding/json"
    _msFmt "fmt"
{extra_imports}
)

{user_code}

func main() {{
{chr(10).join(blocks)}
}}
"""
    return GeneratedHarness(language="go", source_code=source)
