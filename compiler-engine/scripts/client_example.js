/**
 * Reusable JavaScript/Browser/Node.js REST client for integrating the
 * standalone Compiler Engine into Memory Stack (React, Next.js, Vue, Express, etc.).
 *
 * Notice: NEVER expose Judge0 upstream credentials in frontend code.
 * Point baseUrl at your Compiler Engine API (or your backend proxy).
 */
export class CompilerEngineClient {
  constructor({ baseUrl = "http://localhost:8000", apiKey = null } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.apiKey = apiKey;
  }

  _headers(extra = {}) {
    const headers = { "Content-Type": "application/json", ...extra };
    if (this.apiKey) headers["X-API-Key"] = this.apiKey;
    return headers;
  }

  async _request(path, options = {}) {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: this._headers(options.headers),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(data?.message || `Compiler API HTTP ${res.status}`);
      err.status = res.status;
      err.payload = data;
      throw err;
    }
    return data;
  }

  health() {
    return this._request("/api/compiler/health");
  }

  languages(refresh = false) {
    return this._request(`/api/compiler/languages?refresh=${refresh}`);
  }

  execute({ language, sourceCode, stdin = "", expectedOutput, wait = true, limits, idempotencyKey }) {
    const headers = idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {};
    return this._request("/api/compiler/execute", {
      method: "POST",
      headers,
      body: JSON.stringify({
        language,
        source_code: sourceCode,
        stdin,
        ...(expectedOutput !== undefined ? { expected_output: expectedOutput } : {}),
        wait,
        ...(limits ? { limits } : {}),
      }),
    });
  }

  getSubmission(token) {
    return this._request(`/api/compiler/submission/${encodeURIComponent(token)}`);
  }

  runTests({
    language,
    sourceCode,
    problem,
    testCases,
    isolateTestCases = false,
    includeHiddenDetails = false,
    limits,
  }) {
    return this._request("/api/compiler/run-tests", {
      method: "POST",
      body: JSON.stringify({
        language,
        source_code: sourceCode,
        problem,
        test_cases: testCases,
        isolate_test_cases: isolateTestCases,
        include_hidden_details: includeHiddenDetails,
        ...(limits ? { limits } : {}),
      }),
    });
  }
}
