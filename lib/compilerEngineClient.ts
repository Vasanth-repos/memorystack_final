import type { CompilerLanguage, SupportedLanguage } from '../types/problem.ts';
import type { SubmissionResponse, SubmissionStatus, TestResult } from '../types/compiler.ts';

export const COMPILER_LANGUAGE_OPTIONS: { value: CompilerLanguage; label: string; apiKey: string }[] = [
  { value: 'python', label: 'Python 3', apiKey: 'python3' },
  { value: 'cpp', label: 'C++17', apiKey: 'cpp' },
  { value: 'java', label: 'Java 17', apiKey: 'java' },
  { value: 'javascript', label: 'JS (Node)', apiKey: 'javascript' },
  { value: 'c', label: 'C', apiKey: 'c' },
  { value: 'go', label: 'Go', apiKey: 'go' },
  { value: 'php', label: 'PHP', apiKey: 'php' },
  { value: 'ruby', label: 'Ruby', apiKey: 'ruby' },
];

export const CORE_SUPPORTED_LANGUAGES: SupportedLanguage[] = ['python', 'cpp', 'java'];

export function isCoreSupportedLanguage(language: CompilerLanguage): language is SupportedLanguage {
  return language === 'python' || language === 'cpp' || language === 'java';
}

export function toCompilerEngineLanguage(language: CompilerLanguage): string {
  switch (language) {
    case 'python':
      return 'python3';
    case 'cpp':
      return 'cpp';
    case 'java':
      return 'java';
    case 'javascript':
      return 'javascript';
    case 'c':
      return 'c';
    case 'go':
      return 'go';
    case 'php':
      return 'php';
    case 'ruby':
      return 'ruby';
  }
}

export function getCompilerEngineUrl(): string | null {
  const raw =
    typeof process !== 'undefined' && process.env
      ? process.env.EXPO_PUBLIC_COMPILER_API_URL
      : undefined;
  const cleaned = (raw || '').trim().replace(/\/+$/, '');
  return cleaned.length > 0 ? cleaned : null;
}

export function getCompilerEngineApiKey(): string | null {
  const raw =
    typeof process !== 'undefined' && process.env
      ? process.env.EXPO_PUBLIC_COMPILER_API_KEY
      : undefined;
  const cleaned = (raw || '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export interface InferredParamSpec {
  name: string;
  type:
    | 'int'
    | 'long'
    | 'float'
    | 'double'
    | 'bool'
    | 'string'
    | 'list[int]'
    | 'list[long]'
    | 'list[float]'
    | 'list[double]'
    | 'list[bool]'
    | 'list[string]'
    | 'list[list[int]]'
    | 'list[list[string]]';
}

export interface InferredFunctionMeta {
  functionName: string;
  className: string;
  callStyle?: 'function' | 'method';
  parameters: InferredParamSpec[];
  returnType: InferredParamSpec['type'];
}

function mapPythonTypeHint(raw?: string): InferredParamSpec['type'] | null {
  if (!raw) return null;
  const t = raw.trim().replace(/\s+/g, '').replace(/^List\[/, 'list[').replace(/^list\[List\[/, 'list[list[');
  switch (t) {
    case 'int':
      return 'int';
    case 'float':
      return 'double';
    case 'bool':
      return 'bool';
    case 'str':
      return 'string';
    case 'list[int]':
      return 'list[int]';
    case 'list[float]':
      return 'list[double]';
    case 'list[bool]':
      return 'list[bool]';
    case 'list[str]':
      return 'list[string]';
    case 'list[list[int]]':
      return 'list[list[int]]';
    case 'list[list[str]]':
      return 'list[list[string]]';
    default:
      return null;
  }
}

function inferTypeFromValue(value: unknown): InferredParamSpec['type'] | null {
  if (typeof value === 'boolean') return 'bool';
  if (typeof value === 'number') return Number.isInteger(value) ? 'int' : 'double';
  if (typeof value === 'string') return 'string';
  if (Array.isArray(value)) {
    if (value.length === 0) return 'list[int]';
    const first = value[0];
    if (Array.isArray(first)) {
      if (first.length === 0) return 'list[list[int]]';
      if (typeof first[0] === 'string') return 'list[list[string]]';
      if (typeof first[0] === 'number' && Number.isInteger(first[0])) return 'list[list[int]]';
      return null;
    }
    if (typeof first === 'boolean') return 'list[bool]';
    if (typeof first === 'number') return Number.isInteger(first) ? 'list[int]' : 'list[double]';
    if (typeof first === 'string') return 'list[string]';
  }
  return null;
}

/**
 * Derive structured function metadata from the problem's own Python starter stub
 * (structured contract controlled by Memory Stack templates — never parses user code).
 */
export function inferFunctionMetaFromStarter(
  pythonStarter?: string | null,
  sampleInputs?: unknown[],
  sampleExpected?: unknown
): InferredFunctionMeta | null {
  if (!pythonStarter) return null;
  const classMatch = pythonStarter.match(/class\s+([A-Za-z_][A-Za-z0-9_]*)\s*[:(]/);
  const defMatch = pythonStarter.match(/def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*(?:->\s*([^:\n]+))?\s*:/);
  if (!defMatch) return null;

  const functionName = defMatch[1];
  const rawParams = defMatch[2]
    .split(',')
    .map(p => p.trim())
    .filter(p => p && p !== 'self' && p !== 'cls');

  const parameters: InferredParamSpec[] = [];
  for (let i = 0; i < rawParams.length; i++) {
    const seg = rawParams[i].split('=')[0].trim();
    const [nameRaw, hintRaw] = seg.split(':').map(s => s.trim());
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nameRaw)) return null;
    const mapped =
      mapPythonTypeHint(hintRaw) ??
      (sampleInputs && i < sampleInputs.length ? inferTypeFromValue(sampleInputs[i]) : null);
    if (!mapped) return null;
    parameters.push({ name: nameRaw, type: mapped });
  }

  const returnType =
    mapPythonTypeHint(defMatch[3]) ??
    (sampleExpected !== undefined ? inferTypeFromValue(sampleExpected) : null);
  if (!returnType) return null;

  return {
    functionName,
    className: classMatch ? classMatch[1] : 'Solution',
    parameters,
    returnType,
  };
}

function cParamList(params: InferredParamSpec[]): string {
  const parts: string[] = [];
  const map: Record<string, string> = {
    int: 'int',
    long: 'long long',
    float: 'float',
    double: 'double',
    bool: 'bool',
    string: 'const char*',
  };
  for (const p of params) {
    if (p.type in map) {
      parts.push(`${map[p.type]} ${p.name}`);
    } else if (p.type.startsWith('list[list[') && p.type.endsWith(']]')) {
      const inner = p.type.slice(10, -2);
      parts.push(`${map[inner] || 'int'}** ${p.name}, int ${p.name}Size, int* ${p.name}ColSize`);
    } else if (p.type.startsWith('list[') && p.type.endsWith(']')) {
      const inner = p.type.slice(5, -1);
      parts.push(`${map[inner] || 'int'}* ${p.name}, int ${p.name}Size`);
    }
  }
  return parts.join(', ');
}

function cReturnType(ret: InferredParamSpec['type']): {
  typeStr: string;
  extraParams: string;
} {
  const map: Record<string, string> = {
    int: 'int',
    long: 'long long',
    float: 'float',
    double: 'double',
    bool: 'bool',
    string: 'const char*',
  };
  if (ret in map) return { typeStr: map[ret], extraParams: '' };
  if (ret.startsWith('list[list[') && ret.endsWith(']]')) {
    const inner = ret.slice(10, -2);
    return {
      typeStr: `${map[inner] || 'int'}**`,
      extraParams: 'int* returnSize, int** returnColumnSizes',
    };
  }
  if (ret.startsWith('list[') && ret.endsWith(']')) {
    const inner = ret.slice(5, -1);
    return {
      typeStr: `${map[inner] || 'int'}*`,
      extraParams: 'int* returnSize',
    };
  }
  return { typeStr: 'int', extraParams: '' };
}

function goType(t: InferredParamSpec['type']): string {
  const map: Record<string, string> = {
    int: 'int',
    long: 'int64',
    float: 'float32',
    double: 'float64',
    bool: 'bool',
    string: 'string',
    'list[int]': '[]int',
    'list[long]': '[]int64',
    'list[float]': '[]float32',
    'list[double]': '[]float64',
    'list[bool]': '[]bool',
    'list[string]': '[]string',
    'list[list[int]]': '[][]int',
    'list[list[string]]': '[][]string',
  };
  return map[t] || 'int';
}

export function getCompilerStarterCode(
  language: CompilerLanguage,
  starterCode: Partial<Record<SupportedLanguage, string>> | undefined
): string {
  if (isCoreSupportedLanguage(language)) {
    return starterCode?.[language] ?? '';
  }

  const meta = inferFunctionMetaFromStarter(starterCode?.python);
  const fn = meta?.functionName ?? 'solve';
  const paramNames = meta ? meta.parameters.map(p => p.name) : ['input'];

  switch (language) {
    case 'javascript':
      return `function ${fn}(${paramNames.join(', ')}) {\n  // Write your code here\n}\n`;
    case 'php':
      return `<?php\nfunction ${fn}(${paramNames.map(n => `$${n}`).join(', ')}) {\n    // Write your code here\n}\n`;
    case 'ruby':
      return `def ${fn}(${paramNames.join(', ')})\n  # Write your code here\nend\n`;
    case 'go': {
      const goParams = meta
        ? meta.parameters.map(p => `${p.name} ${goType(p.type)}`).join(', ')
        : 'input string';
      const goRet = meta ? goType(meta.returnType) : 'string';
      return `func ${fn}(${goParams}) ${goRet} {\n\t// Write your code here\n}\n`;
    }
    case 'c': {
      const ret = cReturnType(meta?.returnType ?? 'int');
      const params = meta ? cParamList(meta.parameters) : 'const char* input';
      const fullParams = ret.extraParams
        ? `${params}${params ? ', ' : ''}${ret.extraParams}`
        : params;
      return `${ret.typeStr} ${fn}(${fullParams}) {\n    // Write your code here\n}\n`;
    }
  }
}

export function mapEngineStatus(status?: string | null): SubmissionStatus {
  switch (status) {
    case 'queued':
      return 'queued';
    case 'processing':
      return 'processing';
    case 'accepted':
      return 'accepted';
    case 'wrong_answer':
      return 'wrong_answer';
    case 'compilation_error':
    case 'compilation_time_limit_exceeded':
    case 'syntax_error':
      return 'compile_error';
    case 'runtime_error':
    case 'segmentation_fault':
    case 'output_limit_exceeded':
      return 'runtime_error';
    case 'time_limit_exceeded':
      return 'time_limit';
    case 'memory_limit_exceeded':
      return 'memory_limit';
    default:
      return 'internal_error';
  }
}

interface EngineDiagnostic {
  severity?: string;
  message?: string;
  file?: string | null;
  line?: number | null;
  column?: number | null;
}

interface EngineTestCaseResult {
  index: number;
  id?: string | null;
  is_hidden?: boolean;
  passed: boolean;
  status: string;
  input?: unknown;
  expected_output?: unknown;
  actual_output?: unknown;
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  error_message?: string | null;
  time_seconds?: number | null;
  memory_kb?: number | null;
  diagnostics?: EngineDiagnostic[];
}

export interface EngineRunTestsResponse {
  language: string;
  language_id: number;
  language_name?: string | null;
  execution_mode: 'stdio' | 'function';
  status: string;
  all_passed: boolean;
  total_tests: number;
  passed_count: number;
  failed_count: number;
  compile_output?: string | null;
  stderr?: string | null;
  diagnostics?: EngineDiagnostic[];
  total_time_seconds?: number | null;
  max_memory_kb?: number | null;
  results: EngineTestCaseResult[];
  submission_tokens: string[];
}

function formatValue(val: unknown): string {
  if (val === undefined || val === null) return '';
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

export function formatDiagnosticsText(
  diagnostics: EngineDiagnostic[] | undefined,
  compileOutput?: string | null,
  stderr?: string | null
): string {
  const parts: string[] = [];
  if (diagnostics && diagnostics.length > 0) {
    const lines = diagnostics.map(d => {
      const loc = [d.file, d.line, d.column].filter(v => v !== undefined && v !== null).join(':');
      return loc ? `${loc}: ${d.message || ''}` : d.message || '';
    });
    parts.push(lines.join('\n'));
  }
  if (compileOutput && compileOutput.trim()) {
    parts.push(compileOutput.trim());
  }
  if (stderr && stderr.trim() && stderr.trim() !== (compileOutput || '').trim()) {
    parts.push(stderr.trim());
  }
  return parts.join('\n\n');
}

export function mapEngineRunTestsResponse(
  res: EngineRunTestsResponse,
  mode: 'run' | 'submit'
): SubmissionResponse {
  const status = mapEngineStatus(res.status);
  const runtimeMs =
    res.total_time_seconds !== undefined && res.total_time_seconds !== null
      ? Math.round(res.total_time_seconds * 1000)
      : undefined;
  const compilerOutput = formatDiagnosticsText(res.diagnostics, res.compile_output, res.stderr);

  const visibleResults: TestResult[] | undefined =
    mode === 'run' || status !== 'accepted'
      ? res.results.map(item => ({
          index: item.index,
          passed: item.passed,
          input: item.is_hidden ? undefined : formatValue(item.input),
          expected: item.is_hidden ? undefined : formatValue(item.expected_output),
          actual: item.is_hidden ? undefined : formatValue(item.actual_output ?? item.error_message),
          runtimeMs:
            item.time_seconds !== undefined && item.time_seconds !== null
              ? Math.round(item.time_seconds * 1000)
              : undefined,
        }))
      : undefined;

  const firstFailure = res.results.find(r => !r.passed);
  const failureSummary =
    status === 'accepted'
      ? undefined
      : firstFailure?.error_message ||
        `${status.replaceAll('_', ' ')} (${res.passed_count}/${res.total_tests} passed)`;

  return {
    submissionId: res.submission_tokens?.[0] || `${mode}-${Date.now()}`,
    status,
    testsPassed: res.passed_count,
    testsTotal: res.total_tests,
    runtimeMs,
    memoryKb: res.max_memory_kb ?? undefined,
    compilerOutput:
      compilerOutput ||
      (status === 'accepted' ? `All ${res.total_tests} test cases passed via ${res.language_name || res.language}.` : ''),
    failureSummary,
    visibleResults,
  };
}

export async function callCompilerEngineRunTests(params: {
  baseUrl: string;
  apiKey?: string | null;
  language: CompilerLanguage;
  sourceCode: string;
  problemId?: string;
  comparisonMode?: 'exact' | 'json' | 'tokens' | 'float';
  unordered?: boolean;
  functionMeta?: InferredFunctionMeta | null;
  tests: Array<{
    input: string;
    expectedOutput: string;
    parsedInputs?: unknown[];
    parsedExpected?: unknown;
    isHidden?: boolean;
  }>;
  mode: 'run' | 'submit';
  timeoutMs?: number;
}): Promise<SubmissionResponse> {
  const {
    baseUrl,
    apiKey,
    language,
    sourceCode,
    problemId,
    comparisonMode,
    unordered,
    functionMeta,
    tests,
    mode,
    timeoutMs = 30000,
  } = params;

  const useFunctionMode =
    Boolean(functionMeta) &&
    tests.every(t => Array.isArray(t.parsedInputs) && t.parsedInputs.length === functionMeta!.parameters.length);

  const problemPayload = useFunctionMode
    ? {
        id: problemId,
        execution_mode: 'function',
        function_name: functionMeta!.functionName,
        class_name: functionMeta!.className,
        call_style: functionMeta!.callStyle ?? 'function',
        parameters: functionMeta!.parameters,
        return_type: functionMeta!.returnType,
        comparison_mode: comparisonMode || 'json',
        unordered_list_comparison: Boolean(unordered),
      }
    : {
        id: problemId,
        execution_mode: 'stdio',
        comparison_mode: comparisonMode === 'float' ? 'float' : 'tokens',
        ignore_trailing_whitespace: true,
      };

  const testCasesPayload = tests.map((t, idx) => ({
    id: `t${idx + 1}`,
    ...(useFunctionMode
      ? { inputs: t.parsedInputs, expected_output: t.parsedExpected ?? t.expectedOutput }
      : { stdin: t.input, expected_output: t.expectedOutput }),
    is_hidden: Boolean(t.isHidden ?? mode === 'submit'),
  }));

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers['X-API-Key'] = apiKey;

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;

  try {
    const response = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/compiler/run-tests`, {
      method: 'POST',
      headers,
      signal: controller?.signal,
      body: JSON.stringify({
        language: toCompilerEngineLanguage(language),
        source_code: sourceCode,
        problem: problemPayload,
        test_cases: testCasesPayload,
        isolate_test_cases: false,
        include_hidden_details: false,
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.message || `Compiler engine returned HTTP ${response.status}`);
    }
    return mapEngineRunTestsResponse(data as EngineRunTestsResponse, mode);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
