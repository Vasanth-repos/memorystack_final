# Memory Stack Standalone Compiler Engine

An independent, reusable, multi-language compiler and LeetCode-style problem execution engine built with **Python 3, FastAPI, Pydantic, HTTPX, Judge0 Community Edition, Docker, and Pytest**.

It exposes clean REST APIs with zero coupling to any specific frontend, database, or authentication system so it can be integrated directly into **Memory Stack** (or any other platform).

## Supported Languages (Dynamic Judge0 Resolution)

Language IDs are **never hardcoded**. At runtime, `LanguageService` fetches `GET {JUDGE0_BASE_URL}/languages`, resolves all 8 mandatory languages dynamically (picking the latest version), caches the mapping with TTL, and validates every execution request against it:

| Canonical Key | Display Name | Aliases | Harness Support |
| --- | --- | --- | --- |
| `cpp` | C++ | `c++`, `cpp`, `g++`, `cxx`, `cc` | Function (`foo(...)`) |
| `java` | Java | `java`, `jdk`, `openjdk` | Class method (`class Solution`) |
| `python3` | Python 3 | `python3`, `python`, `py`, `py3` | Function or `Solution` method |
| `php` | PHP | `php`, `php8`, `php7` | Function or `Solution` method |
| `ruby` | Ruby | `ruby`, `rb` | Function or `Solution` method |
| `javascript` | JavaScript (Node.js) | `javascript`, `js`, `node`, `nodejs`, `node.js` | Function or `Solution` method |
| `c` | C | `c`, `gcc` | Function (LeetCode C convention) |
| `go` | Go | `go`, `golang` | Function (`func foo(...)`) |

## Architecture

```text
compiler-engine/
  app/
    main.py                  # FastAPI app factory, lifespan, CORS, error handlers
    api/compiler.py          # REST routes under /api/compiler/*
    core/
      config.py              # Pydantic Settings from env / .env
      security.py            # Rate limiting, concurrency, request size, dedup, API key, redaction
      diagnostics.py         # Judge0 status classification + file/line/col parser
    schemas/
      execution.py           # Execute, Submission, Language, Health, Diagnostic models
      problem.py             # Structured ProblemMetadata, TestCaseInput, RunTests models
    services/
      judge0_service.py      # Async HTTPX Judge0 CE client (base64, retry, bounded polling)
      language_service.py    # Dynamic Judge0 /languages resolver + TTL cache
      execution_service.py   # Orchestrates limits, concurrency, dedup, diagnostics
      harness_service.py     # Template-based harnesses for all 8 languages (no regex parsing)
      problem_runner.py      # STDIO (Mode A) and Function (Mode B) test suite runner
  scripts/
    judge0_check.py          # Verify Judge0 connectivity & dynamic language IDs
    verify_live.py           # Real end-to-end tests: 8 languages x 11 scenarios
    client_example.py        # Reusable Python async client for Memory Stack
    client_example.js        # Reusable JavaScript/Browser/Node client
  tests/
    test_api.py              # Endpoint contracts, polling, validation, security
    test_execution.py        # Status classification, diagnostics, base64, truncation
    test_languages.py        # Dynamic resolution, aliases, caching, overrides
    test_problem_runner.py   # Harness generation (8 langs), hidden test masking
    test_live_judge0.py      # Live Judge0 pytest suite (RUN_LIVE_TESTS=1)
  Dockerfile
  docker-compose.yml         # Compiler Engine + self-hosted Judge0 CE (server, worker, postgres, redis)
  judge0.conf
  requirements.txt
  requirements-dev.txt
  .env.example
```

## Quick Start (Local Python)

```bash
cd compiler-engine
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
# Linux / macOS
# source .venv/bin/activate

pip install -r requirements-dev.txt
cp .env.example .env
# Edit .env to set JUDGE0_BASE_URL (self-hosted recommended; https://ce.judge0.com for dev testing)

uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Interactive OpenAPI docs are available at `http://localhost:8000/docs`.

## Deploy Self-Hosted Judge0 CE (Recommended for Production)

> Never rely on public `https://ce.judge0.com` as an unlimited production service.

```bash
cp .env.example .env
# Set strong JUDGE0_POSTGRES_PASSWORD and JUDGE0_REDIS_PASSWORD in .env
docker compose up -d --build
```

Verify connectivity and dynamic language resolution:

```bash
python scripts/judge0_check.py
```

Note on Docker Desktop (Windows/macOS): Judge0's `isolate` sandbox runs inside `judge0-server`/`judge0-worker` with `privileged: true`. If your host kernel uses cgroups v2 without compatibility flags, check Judge0's official deployment notes at <https://github.com/judge0/judge0>.

## API Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/compiler/health` | Engine + Judge0 health, latency, resolved language count, active executions |
| `GET` | `/api/compiler/languages` | Dynamically resolved 8 supported languages (`?refresh=true` bypasses cache) |
| `POST` | `/api/compiler/execute` | Execute complete source code (`wait=true` bounded poll, `wait=false` returns `202`) |
| `GET` | `/api/compiler/submission/{token}` | Poll async execution result (`202` if pending, `200` if finished, `404` if missing) |
| `POST` | `/api/compiler/run-tests` | Run public & hidden test cases in Mode A (`stdio`) or Mode B (`function`) |

### Mode A: Standard Program Execution (`POST /api/compiler/execute`)

```json
{
  "language": "python3",
  "source_code": "a, b = map(int, input().split())\nprint(a + b)",
  "stdin": "17 25\n",
  "wait": true,
  "limits": {
    "cpu_time_limit": 2.0,
    "memory_limit_kb": 128000
  }
}
```

Optional headers:
- `X-API-Key`: Required only when `COMPILER_API_KEY` is configured on the server.
- `Idempotency-Key`: Safely returns the existing submission (`deduplicated: true`) instead of re-executing.

### Mode B: Function-Based Problem Execution (`POST /api/compiler/run-tests`)

```json
{
  "language": "python3",
  "source_code": "def twoSum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        if target - n in seen:\n            return [seen[target - n], i]\n        seen[n] = i",
  "problem": {
    "id": "two-sum",
    "execution_mode": "function",
    "function_name": "twoSum",
    "class_name": "Solution",
    "parameters": [
      { "name": "nums", "type": "list[int]" },
      { "name": "target", "type": "int" }
    ],
    "return_type": "list[int]"
  },
  "test_cases": [
    { "id": "t1", "inputs": [[2, 7, 11, 15], 9], "expected_output": [0, 1], "is_hidden": false },
    { "id": "t2", "inputs": [[3, 2, 4], 6], "expected_output": [1, 2], "is_hidden": true }
  ],
  "isolate_test_cases": false,
  "include_hidden_details": false
}
```

#### Supported Structured Types
`int`, `long`, `float`, `double`, `bool`, `string`, `list[int]`, `list[long]`, `list[float]`, `list[double]`, `list[bool]`, `list[string]`, `list[list[int]]`, `list[list[string]]`.

#### Function Signature Expectations (Mode B)
- **Python 3 / JS / PHP / Ruby**: Top-level function `function_name(...)` OR method on `class Solution`.
- **C++**: Top-level function matching `return_type function_name(params...)` (common STL headers pre-included).
- **Java**: `class Solution` (configurable via `problem.class_name`) containing `public <returnType> function_name(...)`.
- **Go**: Function definition only (`func function_name(...) <returnType>` — no `package main` or `func main()`).
- **C**: LeetCode C convention:
  - `list[T]` parameter -> `(T* name, int nameSize)`
  - `list[list[T]]` parameter -> `(T** name, int nameSize, int* nameColSize)`
  - `list[T]` return type -> trailing `int* returnSize` out-parameter (returned buffer is `free()`d by harness).

> `isolate_test_cases: false` (default) compiles once and executes all test cases in a single Judge0 submission with per-case exception handling. Set `isolate_test_cases: true` for strict per-case TLE/MLE/SIGSEGV isolation.

## Memory Stack Integration

Copy either reusable client into your Memory Stack backend or frontend:
- **Python backend**: [`scripts/client_example.py`](scripts/client_example.py)
- **JavaScript / React / Node.js**: [`scripts/client_example.js`](scripts/client_example.js)

Keep `JUDGE0_API_KEY` and `JUDGE0_AUTH_TOKEN` strictly on the compiler-engine server; never expose them to browsers.

## Error Diagnostics

Recognized `status` values:
`queued`, `processing`, `accepted`, `wrong_answer`, `compilation_error`, `compilation_time_limit_exceeded`, `syntax_error`, `runtime_error`, `segmentation_fault`, `time_limit_exceeded`, `memory_limit_exceeded`, `output_limit_exceeded`, `internal_error`.

Raw `compile_output`, `stdout`, `stderr`, and `message` are always preserved verbatim alongside structured `diagnostics` (`file`, `line`, `column`, `severity`, `message`).

## Security Controls

- Zero host execution (`subprocess`, `eval`, `exec`, `os.system` are never used).
- All untrusted code runs inside Judge0's isolated sandbox.
- Hard server ceilings clamp CPU, wall-clock, memory, stack, process count, and output size.
- Request body, source code, stdin, and test case count limits enforced (`413`/`400`/`422`).
- Per-IP sliding-window rate limiter (`429` with `Retry-After`).
- Async concurrency semaphore (`503` when saturated).
- Duplicate submission guard (`409` on rapid duplicates; `Idempotency-Key` safe reuse).
- Upstream secrets automatically redacted from logs and error responses.
- Security response headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Cache-Control`).

## Testing

### 1. Unit Tests (no Judge0 required)

```bash
pytest -m "not live"
```

### 2. Live Execution Verification (all 8 languages x 11 scenarios)

Start the compiler engine (pointing to a reachable Judge0 server), then run:

```bash
python scripts/verify_live.py --base-url http://127.0.0.1:8000
```

Or via Pytest:

```bash
# Windows PowerShell
$env:RUN_LIVE_TESTS="1"
pytest -m live
```

## Troubleshooting

- **`health.status == "unhealthy"`**: `JUDGE0_BASE_URL` is unreachable. Check firewall/network or confirm `docker compose ps` shows `judge0-server` and `judge0-worker` running.
- **`missing_languages` non-empty**: Judge0 image does not expose the expected runtime. Inspect `GET {JUDGE0_BASE_URL}/languages` or explicitly configure `JUDGE0_LANG_OVERRIDE_<LANG>` in `.env`.
- **`429` from upstream Judge0**: You are likely hitting public `ce.judge0.com` rate limits. Deploy self-hosted Judge0 CE via `docker-compose.yml`.
- **Docker `isolate` / cgroup errors on Linux/WSL2**: Verify privileged mode and cgroup compatibility in your Docker Engine configuration.
