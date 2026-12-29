"""End-to-end live verification against a running Compiler Engine API.

Executes REAL programs across ALL 8 mandatory languages for all 10 required scenarios:
  1. Hello World
  2. Integer addition
  3. Custom standard input
  4. Multiple test cases (STDIO)
  5. Syntax / compilation error
  6. Runtime error
  7. Wrong output
  8. Infinite loop timeout
  9. Empty source code (422)
 10. Invalid language (400)
Plus Mode B function-based execution (addNumbers) across all 8 languages!

Usage:
  python scripts/verify_live.py --base-url http://127.0.0.1:8000
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import time
from typing import Any

import httpx

SAMPLES: dict[str, dict[str, str]] = {
    "cpp": {
        "hello": '#include <iostream>\nint main(){ std::cout << "Hello, World!\\n"; return 0; }',
        "add": '#include <iostream>\nint main(){ int a,b; std::cin >> a >> b; std::cout << (a+b) << "\\n"; return 0; }',
        "echo": '#include <iostream>\n#include <string>\nint main(){ std::string s; std::getline(std::cin, s); std::cout << "ECHO:" << s << "\\n"; return 0; }',
        "syntax": '#include <iostream>\nint main(){ std::cout << "oops" return 0; }',
        "runtime": '#include <iostream>\n#include <vector>\nint main(){ std::vector<int> v; std::cout << v.at(10); return 0; }',
        "wrong": '#include <iostream>\nint main(){ int a,b; std::cin >> a >> b; std::cout << (a-b) << "\\n"; return 0; }',
        "infinite": 'int main(){ while(true){} return 0; }',
        "fn_add": 'int addNumbers(int a, int b) { return a + b; }',
    },
    "java": {
        "hello": 'public class Main { public static void main(String[] args){ System.out.println("Hello, World!"); } }',
        "add": 'import java.util.*; public class Main { public static void main(String[] args){ Scanner sc=new Scanner(System.in); System.out.println(sc.nextInt()+sc.nextInt()); } }',
        "echo": 'import java.util.*; public class Main { public static void main(String[] args){ Scanner sc=new Scanner(System.in); System.out.println("ECHO:"+sc.nextLine()); } }',
        "syntax": 'public class Main { public static void main(String[] args){ System.out.println("oops") } }',
        "runtime": 'public class Main { public static void main(String[] args){ int x = 1 / 0; System.out.println(x); } }',
        "wrong": 'import java.util.*; public class Main { public static void main(String[] args){ Scanner sc=new Scanner(System.in); System.out.println(sc.nextInt()-sc.nextInt()); } }',
        "infinite": 'public class Main { public static void main(String[] args){ while(true){} } }',
        "fn_add": 'class Solution { public int addNumbers(int a, int b) { return a + b; } }',
    },
    "python3": {
        "hello": 'print("Hello, World!")',
        "add": 'a, b = map(int, input().split())\nprint(a + b)',
        "echo": 'print("ECHO:" + input())',
        "syntax": 'def broken(\n    print("oops")',
        "runtime": 'x = 1 / 0\nprint(x)',
        "wrong": 'a, b = map(int, input().split())\nprint(a - b)',
        "infinite": 'while True:\n    pass',
        "fn_add": 'def addNumbers(a: int, b: int) -> int:\n    return a + b',
    },
    "php": {
        "hello": '<?php echo "Hello, World!\\n";',
        "add": '<?php $parts = preg_split("/\\s+/", trim(fgets(STDIN))); echo ((int)$parts[0] + (int)$parts[1]) . "\\n";',
        "echo": '<?php echo "ECHO:" . rtrim(fgets(STDIN), "\\r\\n") . "\\n";',
        "syntax": '<?php echo "oops" $x = 1;',
        "runtime": '<?php throw new RuntimeException("boom");',
        "wrong": '<?php $parts = preg_split("/\\s+/", trim(fgets(STDIN))); echo ((int)$parts[0] - (int)$parts[1]) . "\\n";',
        "infinite": '<?php while (true) {}',
        "fn_add": '<?php function addNumbers($a, $b) { return $a + $b; }',
    },
    "ruby": {
        "hello": 'puts "Hello, World!"',
        "add": 'a, b = gets.split.map(&:to_i)\nputs a + b',
        "echo": 'puts "ECHO:#{gets.chomp}"',
        "syntax": 'def broken(\n  puts "oops"\nend',
        "runtime": 'raise StandardError, "boom"',
        "wrong": 'a, b = gets.split.map(&:to_i)\nputs a - b',
        "infinite": 'loop do\nend',
        "fn_add": 'def addNumbers(a, b)\n  a + b\nend',
    },
    "javascript": {
        "hello": 'console.log("Hello, World!");',
        "add": 'const fs = require("fs"); const [a, b] = fs.readFileSync(0, "utf8").trim().split(/\\s+/).map(Number); console.log(a + b);',
        "echo": 'const fs = require("fs"); console.log("ECHO:" + fs.readFileSync(0, "utf8").replace(/\\r?\\n$/, ""));',
        "syntax": 'const x = (;',
        "runtime": 'throw new Error("boom");',
        "wrong": 'const fs = require("fs"); const [a, b] = fs.readFileSync(0, "utf8").trim().split(/\\s+/).map(Number); console.log(a - b);',
        "infinite": 'while (true) {}',
        "fn_add": 'function addNumbers(a, b) { return a + b; }',
    },
    "c": {
        "hello": '#include <stdio.h>\nint main(void){ printf("Hello, World!\\n"); return 0; }',
        "add": '#include <stdio.h>\nint main(void){ int a,b; scanf("%d %d", &a, &b); printf("%d\\n", a+b); return 0; }',
        "echo": '#include <stdio.h>\n#include <string.h>\nint main(void){ char s[256]; if(fgets(s, sizeof(s), stdin)){ s[strcspn(s, "\\r\\n")] = 0; printf("ECHO:%s\\n", s); } return 0; }',
        "syntax": '#include <stdio.h>\nint main(void){ printf("oops") return 0; }',
        "runtime": '#include <stdlib.h>\nint main(void){ abort(); return 0; }',
        "wrong": '#include <stdio.h>\nint main(void){ int a,b; scanf("%d %d", &a, &b); printf("%d\\n", a-b); return 0; }',
        "infinite": 'int main(void){ while(1){} return 0; }',
        "fn_add": 'int addNumbers(int a, int b) { return a + b; }',
    },
    "go": {
        "hello": 'package main\nimport "fmt"\nfunc main(){ fmt.Println("Hello, World!") }',
        "add": 'package main\nimport "fmt"\nfunc main(){ var a,b int; fmt.Scan(&a,&b); fmt.Println(a+b) }',
        "echo": 'package main\nimport ("bufio"; "fmt"; "os"; "strings")\nfunc main(){ s,_ := bufio.NewReader(os.Stdin).ReadString(\'\\n\'); fmt.Println("ECHO:" + strings.TrimRight(s, "\\r\\n")) }',
        "syntax": 'package main\nimport "fmt"\nfunc main(){ fmt.Println("oops" }',
        "runtime": 'package main\nfunc main(){ panic("boom") }',
        "wrong": 'package main\nimport "fmt"\nfunc main(){ var a,b int; fmt.Scan(&a,&b); fmt.Println(a-b) }',
        "infinite": 'package main\nfunc main(){ for {} }',
        "fn_add": 'func addNumbers(a int, b int) int { return a + b }',
    },
}


async def run_verification(base_url: str, api_key: str, languages_filter: list[str] | None) -> int:
    headers = {"X-API-Key": api_key} if api_key else {}
    failures: list[str] = []
    passed = 0

    async with httpx.AsyncClient(base_url=base_url.rstrip("/"), headers=headers, timeout=40.0) as client:
        # Health & languages
        health = await client.get("/api/compiler/health")
        print(f"[HEALTH] HTTP {health.status_code}: {health.json()}")
        if health.status_code != 200 or not health.json().get("judge0_reachable"):
            print("Judge0 is unreachable; aborting live verification.")
            return 1

        langs_resp = await client.get("/api/compiler/languages?refresh=true")
        print(f"[LANGUAGES] HTTP {langs_resp.status_code}: resolved={langs_resp.json().get('count')}/8")
        if langs_resp.json().get("missing_languages"):
            print(f"Missing languages: {langs_resp.json()['missing_languages']}")

        target_langs = languages_filter or list(SAMPLES.keys())
        for lang in target_langs:
            code = SAMPLES[lang]
            print(f"\n=== Testing {lang} ===")

            async def check(label: str, ok: bool, detail: str) -> None:
                nonlocal passed
                if ok:
                    passed += 1
                    print(f"  [PASS] {label}: {detail}")
                else:
                    msg = f"{lang}/{label}: {detail}"
                    failures.append(msg)
                    print(f"  [FAIL] {label}: {detail}")

            # 1. Hello World
            r = await client.post("/api/compiler/execute", json={"language": lang, "source_code": code["hello"]})
            d = r.json()
            await check("hello_world", r.status_code == 200 and d["status"] == "accepted" and (d["stdout"] or "").strip() == "Hello, World!", f"status={d.get('status')} stdout={d.get('stdout')!r}")

            # 2. Integer addition
            r = await client.post("/api/compiler/execute", json={"language": lang, "source_code": code["add"], "stdin": "17 25\n"})
            d = r.json()
            await check("int_addition", r.status_code == 200 and d["status"] == "accepted" and (d["stdout"] or "").strip() == "42", f"status={d.get('status')} stdout={d.get('stdout')!r}")

            # 3. Custom stdin
            r = await client.post("/api/compiler/execute", json={"language": lang, "source_code": code["echo"], "stdin": "MemoryStack-2026\n"})
            d = r.json()
            await check("custom_stdin", r.status_code == 200 and d["status"] == "accepted" and (d["stdout"] or "").strip() == "ECHO:MemoryStack-2026", f"status={d.get('status')} stdout={d.get('stdout')!r}")

            # 4. Multiple test cases (STDIO)
            r = await client.post("/api/compiler/run-tests", json={
                "language": lang,
                "source_code": code["add"],
                "problem": {"execution_mode": "stdio", "comparison_mode": "tokens"},
                "test_cases": [
                    {"id": "t1", "stdin": "1 2\n", "expected_output": "3"},
                    {"id": "t2", "stdin": "-10 25\n", "expected_output": "15", "is_hidden": True},
                ],
            })
            d = r.json()
            await check("multi_test_stdio", r.status_code == 200 and d.get("all_passed") is True and d.get("passed_count") == 2, f"passed={d.get('passed_count')}/{d.get('total_tests')}")

            # 5. Syntax / compilation error
            r = await client.post("/api/compiler/execute", json={"language": lang, "source_code": code["syntax"]})
            d = r.json()
            await check("syntax_error", r.status_code == 200 and d["status"] in ("compilation_error", "syntax_error") and not d["is_success"], f"status={d.get('status')} diagnostics={len(d.get('diagnostics', []))}")

            # 6. Runtime error
            r = await client.post("/api/compiler/execute", json={"language": lang, "source_code": code["runtime"]})
            d = r.json()
            await check("runtime_error", r.status_code == 200 and d["status"] in ("runtime_error", "segmentation_fault") and not d["is_success"], f"status={d.get('status')}")

            # 7. Wrong output
            r = await client.post("/api/compiler/run-tests", json={
                "language": lang,
                "source_code": code["wrong"],
                "problem": {"execution_mode": "stdio", "comparison_mode": "tokens"},
                "test_cases": [{"id": "w1", "stdin": "10 3\n", "expected_output": "13"}],
            })
            d = r.json()
            await check("wrong_output", r.status_code == 200 and d.get("all_passed") is False and d.get("status") == "wrong_answer", f"status={d.get('status')}")

            # 8. Infinite loop timeout
            r = await client.post("/api/compiler/execute", json={
                "language": lang,
                "source_code": code["infinite"],
                "limits": {"cpu_time_limit": 1.0, "wall_time_limit": 2.0},
            })
            d = r.json()
            await check("timeout", r.status_code == 200 and d["status"] == "time_limit_exceeded", f"status={d.get('status')}")

            # 9. Empty source code
            r = await client.post("/api/compiler/execute", json={"language": lang, "source_code": "   "})
            await check("empty_source", r.status_code == 422, f"http={r.status_code}")

            # 10. Invalid language
            r = await client.post("/api/compiler/execute", json={"language": "nonexistent_lang_xyz", "source_code": "print(1)"})
            await check("invalid_language", r.status_code == 400, f"http={r.status_code}")

            # 11. Function-based LeetCode-style harness test
            r = await client.post("/api/compiler/run-tests", json={
                "language": lang,
                "source_code": code["fn_add"],
                "problem": {
                    "id": "add-numbers",
                    "execution_mode": "function",
                    "function_name": "addNumbers",
                    "class_name": "Solution",
                    "parameters": [{"name": "a", "type": "int"}, {"name": "b", "type": "int"}],
                    "return_type": "int",
                },
                "test_cases": [
                    {"id": "f1", "inputs": [2, 3], "expected_output": 5},
                    {"id": "f2", "inputs": [-4, 10], "expected_output": 6, "is_hidden": True},
                ],
            })
            d = r.json()
            await check("function_harness", r.status_code == 200 and d.get("all_passed") is True and d.get("passed_count") == 2, f"status={d.get('status')} passed={d.get('passed_count')}/{d.get('total_tests')}")

    print(f"\n=== SUMMARY: {passed} passed, {len(failures)} failed ===")
    for item in failures:
        print(f"  - {item}")
    return 0 if not failures else 1


def main() -> int:
    parser = argparse.ArgumentParser(description="Live verification for standalone compiler engine.")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000", help="Compiler Engine API base URL")
    parser.add_argument("--api-key", default="", help="Optional X-API-Key header")
    parser.add_argument("--languages", nargs="*", help="Subset of language keys to test")
    args = parser.parse_args()
    started = time.perf_counter()
    rc = asyncio.run(run_verification(args.base_url, args.api_key, args.languages))
    print(f"Elapsed: {time.perf_counter() - started:.2f}s")
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
