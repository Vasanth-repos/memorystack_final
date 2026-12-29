import { HttpError } from './errors.ts';
import type { Language } from './schemas.ts';

export interface JudgeResult {
  status:
    | 'accepted'
    | 'wrong_answer'
    | 'compile_error'
    | 'runtime_error'
    | 'time_limit'
    | 'memory_limit'
    | 'internal_error';
  stdout: string;
  compilerOutput: string;
  runtimeMs?: number;
  memoryKb?: number;
}

const statusMap: Record<number, JudgeResult['status']> = {
  3: 'accepted',
  4: 'wrong_answer',
  5: 'time_limit',
  6: 'compile_error',
  7: 'runtime_error',
  8: 'runtime_error',
  9: 'runtime_error',
  10: 'runtime_error',
  11: 'runtime_error',
  12: 'runtime_error',
  13: 'internal_error',
  14: 'internal_error',
};

function encodeBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function decodeBase64(value?: string | null): string {
  if (!value) return '';
  try {
    const binary = atob(value.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  } catch {
    return value;
  }
}

const dynamicLangCache = new Map<string, number>();

async function resolveJudge0LanguageId(
  base: string,
  headers: Record<string, string>,
  language: string
): Promise<number> {
  const envKey = `JUDGE_LANG_${language.toUpperCase()}_ID`;
  const envVal = Deno.env.get(envKey);
  if (envVal && Number.isFinite(Number(envVal))) return Number(envVal);

  const cached = dynamicLangCache.get(language);
  if (cached) return cached;

  const res = await fetch(`${base}/languages`, { headers });
  if (!res.ok) throw new HttpError(502, 'Could not fetch supported languages from Judge0.');
  const list = (await res.json()) as Array<{ id: number; name: string }>;

  const matchers: Record<string, { re: RegExp; exclude?: RegExp }> = {
    python: { re: /^\s*python\s*\(\s*3\./i, exclude: /python\s*\(\s*2\./i },
    python3: { re: /^\s*python\s*\(\s*3\./i, exclude: /python\s*\(\s*2\./i },
    cpp: { re: /\bc\+\+(?!\w)/i, exclude: /\bc#\b/i },
    java: { re: /^\s*java\s*\(/i, exclude: /javascript/i },
    javascript: { re: /javascript\s*\(\s*node\.?js/i },
    c: { re: /^\s*c\s*\(/i, exclude: /c\+\+|c#|clojure|cobol|common lisp/i },
    go: { re: /^\s*go\s*\(/i, exclude: /groovy/i },
    php: { re: /^\s*php\b/i },
    ruby: { re: /^\s*ruby\b/i },
  };
  const spec = matchers[language];
  if (!spec) throw new HttpError(400, `Unsupported language: ${language}`);

  const candidates = list.filter(
    item => spec.re.test(item.name) && (!spec.exclude || !spec.exclude.test(item.name))
  );
  if (candidates.length === 0) {
    throw new HttpError(503, `Language '${language}' is not available on Judge0.`);
  }
  const picked = candidates[candidates.length - 1];
  dynamicLangCache.set(language, picked.id);
  return picked.id;
}

export async function judge(
  language: Language | string,
  sourceCode: string,
  stdin: string,
  expectedOutput: string,
  timeLimitMs = 2500,
  memoryLimitKb = 262144
): Promise<JudgeResult> {
  const limit = Number(Deno.env.get('MAX_COMPILER_OUTPUT_CHARS') || 4000);

  // Optional: delegate directly to the standalone FastAPI compiler-engine service
  const engineUrl = Deno.env.get('COMPILER_ENGINE_URL')?.replace(/\/+$/, '');
  if (engineUrl) {
    const engineKey = Deno.env.get('COMPILER_ENGINE_API_KEY');
    const engineHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (engineKey) engineHeaders['X-API-Key'] = engineKey;
    const apiLang = language === 'python' ? 'python3' : language;
    const resp = await fetch(`${engineUrl}/api/compiler/execute`, {
      method: 'POST',
      headers: engineHeaders,
      body: JSON.stringify({
        language: apiLang,
        source_code: sourceCode,
        stdin,
        expected_output: expectedOutput,
        wait: true,
        limits: {
          cpu_time_limit: timeLimitMs / 1000,
          memory_limit_kb: memoryLimitKb,
        },
      }),
    });
    if (!resp.ok) throw new HttpError(502, 'Compiler engine service is unavailable.');
    const r = await resp.json();
    const mapped: Record<string, JudgeResult['status']> = {
      accepted: 'accepted',
      wrong_answer: 'wrong_answer',
      time_limit_exceeded: 'time_limit',
      memory_limit_exceeded: 'memory_limit',
      compilation_error: 'compile_error',
      compilation_time_limit_exceeded: 'compile_error',
      syntax_error: 'compile_error',
      runtime_error: 'runtime_error',
      segmentation_fault: 'runtime_error',
      output_limit_exceeded: 'runtime_error',
    };
    return {
      status: mapped[r.status] ?? 'internal_error',
      stdout: String(r.stdout ?? '').slice(0, limit),
      compilerOutput: String(r.compile_output ?? r.stderr ?? r.message ?? '').slice(0, limit),
      runtimeMs: r.time_seconds != null ? Math.round(Number(r.time_seconds) * 1000) : undefined,
      memoryKb: r.memory_kb ?? undefined,
    };
  }

  const base = Deno.env.get('JUDGE_BASE_URL')?.replace(/\/+$/, '');
  const key = Deno.env.get('JUDGE_API_KEY');
  if (Deno.env.get('JUDGE_PROVIDER') !== 'judge0' || !base) {
    throw new HttpError(503, 'Compiler service is not configured.');
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers['X-Auth-Token'] = key;

  const langId = await resolveJudge0LanguageId(base, headers, language);

  const response = await fetch(`${base}/submissions?base64_encoded=true&wait=true`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      language_id: langId,
      source_code: encodeBase64(sourceCode),
      stdin: encodeBase64(stdin),
      expected_output: encodeBase64(expectedOutput),
      cpu_time_limit: timeLimitMs / 1000,
      memory_limit: memoryLimitKb,
    }),
  });
  if (!response.ok) throw new HttpError(502, 'Compiler service is unavailable.');
  const r = await response.json();
  const stdout = decodeBase64(r.stdout).slice(0, limit);
  const compilerOutput = (
    decodeBase64(r.compile_output) ||
    decodeBase64(r.stderr) ||
    decodeBase64(r.message)
  ).slice(0, limit);

  return {
    status: statusMap[r.status?.id] ?? 'internal_error',
    stdout,
    compilerOutput,
    runtimeMs: r.time ? Math.round(Number(r.time) * 1000) : undefined,
    memoryKb: r.memory,
  };
}
