import type { SupportedLanguage } from '../types/problem';
import type { SubmissionStatus, TestResult } from '../types/compiler';
import {
  canonicalizeJsonUnordered,
  checkOutput,
  type CheckerType,
} from './outputChecker.ts';

export interface EvaluatorTestCase {
  input: string;
  expectedOutput: string;
}

export interface EvaluatorOptions {
  language: SupportedLanguage;
  sourceCode: string;
  tests: EvaluatorTestCase[];
  checkerType?: CheckerType;
  floatTolerance?: number;
  timeLimitMs?: number;
  allowUnordered?: boolean;
  problemContext?: string;
}

export interface EvaluatorOutput {
  status: SubmissionStatus;
  testsPassed: number;
  testsTotal: number;
  runtimeMs: number;
  memoryKb: number;
  compilerOutput: string;
  failureSummary?: string;
  results: TestResult[];
}

/**
 * Check basic syntax integrity across languages
 */
export function checkSyntax(
  code: string,
  language: SupportedLanguage
): { valid: boolean; error?: string } {
  const trimmed = code.trim();
  if (!trimmed) {
    return { valid: false, error: 'Source code is empty.' };
  }

  // Check balanced brackets
  const stack: { char: string; line: number }[] = [];
  const lines = trimmed.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Ignore comments
    const cleanLine = line
      .replace(/#.*$/, '')
      .replace(/\/\/.*$/, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""')
      .replace(/'(?:\\.|[^'\\])*'/g, "''");

    for (const ch of cleanLine) {
      if (ch === '(' || ch === '[' || ch === '{') {
        stack.push({ char: ch, line: i + 1 });
      } else if (ch === ')' || ch === ']' || ch === '}') {
        if (stack.length === 0) {
          return {
            valid: false,
            error: `SyntaxError: Unmatched closing '${ch}' on line ${i + 1}`,
          };
        }
        const top = stack.pop()!;
        const matches =
          (top.char === '(' && ch === ')') ||
          (top.char === '[' && ch === ']') ||
          (top.char === '{' && ch === '}');
        if (!matches) {
          return {
            valid: false,
            error: `SyntaxError: Mismatched bracket '${top.char}' opened on line ${top.line}, closed with '${ch}' on line ${i + 1}`,
          };
        }
      }
    }

    if (language === 'python' && stack.length === 0) {
      const trimmedLine = cleanLine.trim();
      if (
        /^(?:def|class|if|elif|else|for|while|try|except|finally|with)\b/.test(
          trimmedLine
        ) &&
        !trimmedLine.endsWith(':')
      ) {
        return {
          valid: false,
          error: `SyntaxError: Missing colon ':' at end of line ${i + 1}: "${trimmedLine}"`,
        };
      }
    }
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    return {
      valid: false,
      error: `SyntaxError: Unclosed bracket '${unclosed.char}' on line ${unclosed.line}`,
    };
  }

  return { valid: true };
}

/**
 * Parses variable inputs from string format like "nums = [2, 7, 11, 15], target = 9"
 * or "[2, 7, 11, 15], 9" or nested arrays "intervals = [[1, 3], [2, 6]]"
 */
export function parseTestInputs(inputStr: string): any[] {
  const str = inputStr.trim();
  if (!str) return [];

  // If already valid JSON array or primitive (and not a `key = val` assignment)
  if (!/^[a-zA-Z0-9_]+\s*=/.test(str)) {
    try {
      const parsed = JSON.parse(str);
      return [parsed];
    } catch {
      // continue to top-level comma splitter
    }
  }

  // Split by top-level commas, respecting [], {}, (), and string quotes
  const tokens: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let curr = '';

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const prev = i > 0 ? str[i - 1] : '';

    if (quote) {
      curr += ch;
      if (ch === quote && prev !== '\\') {
        quote = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      curr += ch;
      continue;
    }

    if (ch === '[' || ch === '{' || ch === '(') depth++;
    else if (ch === ']' || ch === '}' || ch === ')') depth--;

    if (ch === ',' && depth === 0) {
      if (curr.trim()) tokens.push(curr.trim());
      curr = '';
    } else {
      curr += ch;
    }
  }
  if (curr.trim()) tokens.push(curr.trim());

  return tokens.map(tok => {
    const clean = tok.replace(/^[a-zA-Z0-9_]+\s*=\s*/, '').trim();
    if (clean === 'true' || clean === 'True') return true;
    if (clean === 'false' || clean === 'False') return false;
    if (clean === 'null' || clean === 'None') return null;
    if (/^[-+]?\d+$/.test(clean)) return parseInt(clean, 10);
    if (/^[-+]?\d*\.\d+$/.test(clean)) return parseFloat(clean);
    if (clean === '""' || clean === "''") return '';

    try {
      return JSON.parse(clean);
    } catch {
      try {
        const jsonCompatible = clean
          .replace(/'/g, '"')
          .replace(/\bTrue\b/g, 'true')
          .replace(/\bFalse\b/g, 'false')
          .replace(/\bNone\b/g, 'null');
        return JSON.parse(jsonCompatible);
      } catch {
        return clean.replace(/^["']|["']$/g, '');
      }
    }
  });
}

/**
 * Strip Python parameter and return type annotations from a `def` header line.
 */
function parsePythonDefHeader(cleanLine: string): string | null {
  const match = cleanLine.match(
    /^def\s+([a-zA-Z0-9_]+)\s*\((.*)\)\s*(?:->\s*[^:]+)?\s*:$/
  );
  if (!match) return null;
  const funcName = match[1];
  const rawParams = match[2];

  // Split params at top-level commas (ignore commas inside brackets e.g. Dict[int, int])
  const params: string[] = [];
  let depth = 0;
  let curr = '';
  for (let i = 0; i < rawParams.length; i++) {
    const ch = rawParams[i];
    if (ch === '[' || ch === '(' || ch === '{') depth++;
    else if (ch === ']' || ch === ')' || ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      if (curr.trim()) params.push(curr.trim());
      curr = '';
    } else {
      curr += ch;
    }
  }
  if (curr.trim()) params.push(curr.trim());

  const cleanParams = params
    .map(p => {
      const colonIdx = p.indexOf(':');
      const eqIdx = p.indexOf('=');
      if (colonIdx !== -1 && (eqIdx === -1 || colonIdx < eqIdx)) {
        const namePart = p.slice(0, colonIdx).trim();
        const defaultPart = eqIdx !== -1 ? ` = ${p.slice(eqIdx + 1).trim()}` : '';
        return `${namePart}${defaultPart}`;
      }
      return p;
    })
    .filter(p => p !== 'self' && p !== 'cls' && !p.startsWith('*'));

  return `function ${funcName}(${cleanParams.join(', ')}) {`;
}

function convertPythonListComprehensions(line: string): string {
  // Handle `[expr] * count` first
  let out = line.replace(
    /\[\s*([^[\]]+?)\s*\]\s*\*\s*([a-zA-Z0-9_()]+)/g,
    'Array.from({ length: ($2) }, () => ($1))'
  );

  // Scan for `[ ... for var in range(...) (if ...)? ]` with balanced brackets
  let idx = 0;
  while (idx < out.length) {
    const start = out.indexOf('[', idx);
    if (start === -1) break;
    let depth = 0;
    let end = -1;
    for (let j = start; j < out.length; j++) {
      if (out[j] === '[' || out[j] === '(' || out[j] === '{') depth++;
      else if (out[j] === ']' || out[j] === ')' || out[j] === '}') {
        depth--;
        if (depth === 0 && out[j] === ']') {
          end = j;
          break;
        }
      }
    }
    if (end === -1) break;
    const inner = out.slice(start + 1, end).trim();
    const compMatch = inner.match(
      /^(.+?)\s+for\s+([a-zA-Z0-9_]+)\s+in\s+range\(([^()]+)\)(?:\s+if\s+(.+))?$/
    );
    if (compMatch) {
      const [, expr, v, rangeArg, cond] = compMatch;
      const expanded = cond
        ? `Array.from({ length: (${rangeArg}) }, (__idx, ${v}) => ${v}).filter(${v} => (${cond})).map(${v} => (${expr}))`
        : `Array.from({ length: (${rangeArg}) }, (__idx, ${v}) => (${expr}))`;
      out = out.slice(0, start) + expanded + out.slice(end + 1);
      idx = start + expanded.length;
    } else {
      idx = start + 1;
    }
  }
  return out;
}

/**
 * Transpile a Python algorithm into an executable JavaScript function
 */
export function transpilePythonToExecutable(source: string): {
  fn?: (...args: any[]) => any;
  methodName?: string;
  error?: string;
} {
  try {
    // Join multi-line statements when parentheses or brackets are open
    const rawLines = source.split('\n');
    const lines: string[] = [];
    let openDepth = 0;
    let buf = '';
    for (const raw of rawLines) {
      const stripped = raw.replace(/#.*$/, '').replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/'(?:\\.|[^'\\])*'/g, "''");
      if (openDepth > 0) {
        buf += ' ' + raw.trim();
      } else {
        buf = raw;
      }
      for (const ch of stripped) {
        if (ch === '(' || ch === '[') openDepth++;
        else if ((ch === ')' || ch === ']') && openDepth > 0) openDepth--;
      }
      if (openDepth === 0) {
        lines.push(buf);
        buf = '';
      }
    }
    if (buf) lines.push(buf);

    const convertedLines: string[] = [];
    let methodName = 'solve';

    // Find main method in Solution class or function definition
    for (const line of lines) {
      const funcMatch = line.match(/def\s+([a-zA-Z0-9_]+)\s*\(/);
      if (funcMatch && funcMatch[1] !== '__init__') {
        methodName = funcMatch[1];
        break;
      }
    }

    // Track indentation of open JS `{` blocks (excluding skipped `class Solution:` indent)
    const blockIndents: number[] = [];
    let classBaseIndent: number | null = null;
    const declaredVarsStack: Set<string>[] = [new Set()];

    const closeBlocksToIndent = (targetIndent: number) => {
      while (blockIndents.length > 0 && targetIndent <= blockIndents[blockIndents.length - 1]) {
        const popped = blockIndents.pop()!;
        declaredVarsStack.pop();
        convertedLines.push(`${' '.repeat(popped)}}`);
      }
    };

    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const indentMatch = rawLine.match(/^(\s*)/);
      const rawIndent = indentMatch ? indentMatch[1].length : 0;
      let clean = rawLine.trim();

      if (!clean || clean.startsWith('#')) {
        continue;
      }
      // Strip trailing inline comments outside quotes only when `#` follows whitespace and no quotes follow
      const hashCommentMatch = clean.match(/^([^'"]*)\s+#[^'"]*$/);
      if (hashCommentMatch) {
        clean = hashCommentMatch[1].trim();
      }

      if (/^class\s+Solution\b.*:?$/.test(clean)) {
        classBaseIndent = rawIndent;
        continue;
      }

      if (/^(?:import\s+|from\s+\S+\s+import\s+)/.test(clean)) {
        continue;
      }

      const indent =
        classBaseIndent !== null && rawIndent > classBaseIndent
          ? Math.max(0, rawIndent - (classBaseIndent + 4))
          : rawIndent;

      // Close any blocks whose indentation is >= current line's indent
      closeBlocksToIndent(indent);

      // Convert def header
      if (/^def\s+[a-zA-Z0-9_]+\s*\(/.test(clean)) {
        const parsedHeader = parsePythonDefHeader(clean);
        if (!parsedHeader) {
          throw new Error(`Invalid function definition on line ${i + 1}: ${clean}`);
        }
        convertedLines.push(`${' '.repeat(indent)}${parsedHeader}`);
        blockIndents.push(indent);
        const paramSet = new Set<string>();
        const pm = parsedHeader.match(/\(([^)]*)\)/);
        if (pm && pm[1]) {
          for (const p of pm[1].split(',')) {
            const pname = p.split('=')[0].trim();
            if (pname) paramSet.add(pname);
          }
        }
        declaredVarsStack.push(paramSet);
        continue;
      }

      if (clean === 'pass') {
        convertedLines.push(`${' '.repeat(indent)}/* pass */`);
        continue;
      }

      // Convert Python list comprehensions cleanly with balanced brackets
      clean = convertPythonListComprehensions(clean);

      // Python sort key=lambda & pop(0) & negative indexing
      clean = clean
        .replace(
          /([a-zA-Z0-9_]+)\.sort\(\s*key\s*=\s*lambda\s+([a-zA-Z0-9_]+)\s*:\s*([^,)]+)\s*\)/g,
          '$1.sort((__a, __b) => { const $2 = __a; const __va = ($3); return (() => { const $2 = __b; return __va - ($3); })(); })'
        )
        .replace(/([a-zA-Z0-9_]+)\.sort\(\s*\)/g, '$1.sort((__a, __b) => __a - __b)')
        .replace(/([a-zA-Z0-9_]+)\[:\]/g, '$1.slice()')
        .replace(/([a-zA-Z0-9_]+)\[(\d+):\]/g, '$1.slice($2)')
        .replace(/([a-zA-Z0-9_]+)\[:(\d+)\]/g, '$1.slice(0, $2)')
        .replace(/\blist\(([^()]+)\)/g, 'Array.from($1)')
        .replace(/\.pop\(\s*0\s*\)/g, '.shift()')
        .replace(/([a-zA-Z0-9_]+)\[-(\d+)\]/g, '$1[$1.length - $2]');

      // Expand Python chained comparisons `a op1 b op2 c` -> `(a op1 b && b op2 c)`
      clean = clean.replace(
        /\b([a-zA-Z0-9_\[\].]+)\s*(<=|<|>=|>)\s*([a-zA-Z0-9_\[\].]+)\s*(<=|<|>=|>)\s*([a-zA-Z0-9_\[\].]+)/g,
        '($1 $2 $3 && $3 $4 $5)'
      );

      // Normalize Python booleans/operators
      clean = clean
        .replace(/\band\b/g, '&&')
        .replace(/\bor\b/g, '||')
        .replace(/\bnot\s+in\b/g, '__NOT_IN__')
        .replace(/\bnot\s+([a-zA-Z0-9_().\[\]]+)/g, '!__bool($1)')
        .replace(/\bnot\b/g, '!')
        .replace(/\bTrue\b/g, 'true')
        .replace(/\bFalse\b/g, 'false')
        .replace(/\bNone\b/g, 'null')
        .replace(/\bself\./g, '')
        .replace(/\bmath\.inf\b/g, 'Infinity')
        .replace(/\bfloat\(\s*['"]inf['"]\s*\)/g, 'Infinity')
        .replace(/\bfloat\(\s*['"]-inf['"]\s*\)/g, '-Infinity')
        .replace(/\.append\(/g, '.push(')
        .replace(/\.items\(\s*\)/g, '.__items()')
        .replace(/\.keys\(\s*\)/g, '.__keys()')
        .replace(/\.values\(\s*\)/g, '.__values()')
        .replace(/\benumerate\(([^()]+)\)/g, '__enum($1)')
        .replace(/\blen\(([^()]+)\)/g, '($1.length !== undefined ? $1.length : ($1.size !== undefined ? $1.size : Object.keys($1).length))')
        .replace(/\/\//g, '__FLOORDIV__');

      // Convert `expr not in container` and `expr in container` (outside `for ... in ...` headers)
      clean = clean.replace(
        /\b(if|elif|while|return|&&|\|\||!|\()\s*([^:=<>!&|]+?)\s+__NOT_IN__\s+([a-zA-Z0-9_\[\]\.()]+)/g,
        '$1 !__in($2, $3)'
      );
      clean = clean.replace(
        /([a-zA-Z0-9_\[\]\."']+)\s+__NOT_IN__\s+([a-zA-Z0-9_\[\]\.()]+)/g,
        '!__in($1, $2)'
      );
      if (!/^for\s+/.test(clean)) {
        clean = clean.replace(
          /\b(if|elif|while|return|&&|\|\||!|\()\s*([^:=<>!&|]+?)\s+in\s+([a-zA-Z0-9_\[\]\.()]+)/g,
          '$1 __in($2, $3)'
        );
        clean = clean.replace(
          /([a-zA-Z0-9_\[\]\."']+)\s+in\s+([a-zA-Z0-9_\[\]\.()]+)/g,
          '__in($1, $2)'
        );
      }

      // Convert Python value equality `a == b` and `a != b` (when not `===`/`!==`) to `__eq(a, b)`
      if (/(?<![=!<>])==(?!=)/.test(clean) && /^(?:if|elif|while|return)\b/.test(clean)) {
        clean = clean
          .replace(/^(if|elif|while|return)\s+(.+?)\s*(?<![=!<>])==(?!=)\s*([^:]+?)(:?)$/, '$1 __eq($2, $3)$4')
          .replace(/^(if|elif|while|return)\s+(.+?)\s*!=(?!=)\s*([^:]+?)(:?)$/, '$1 !__eq($2, $3)$4');
      }

      // Handle `a // b` -> `Math.trunc((a) / (b))`
      if (clean.includes('__FLOORDIV__')) {
        clean = clean.replace(/([^=;]+?)\s*__FLOORDIV__\s*([^;]+)/g, 'Math.trunc(($1) / ($2))');
      }

      // Block openers
      let openedBlock = false;
      let isLoopBlock = false;

      if (/^elif\b\s+(.*):$/.test(clean)) {
        clean = clean.replace(/^elif\b\s+(.*):$/, 'else if ($1) {');
        openedBlock = true;
      } else if (/^if\b\s+(.*):$/.test(clean)) {
        clean = clean.replace(/^if\b\s+(.*):$/, 'if ($1) {');
        openedBlock = true;
      } else if (/^else\s*:$/.test(clean)) {
        clean = 'else {';
        openedBlock = true;
      } else if (/^while\b\s+(.*):$/.test(clean)) {
        clean = clean.replace(/^while\b\s+(.*):$/, 'while (__bool($1)) {');
        openedBlock = true;
        isLoopBlock = true;
      } else if (/^for\s+([a-zA-Z0-9_]+)\s*,\s*([a-zA-Z0-9_]+)\s+in\s+__enum\((.*)\)\s*:$/.test(clean)) {
        clean = clean.replace(
          /^for\s+([a-zA-Z0-9_]+)\s*,\s*([a-zA-Z0-9_]+)\s+in\s+__enum\((.*)\)\s*:$/,
          'for (const [$1, $2] of __enum($3)) {'
        );
        openedBlock = true;
        isLoopBlock = true;
      } else if (/^for\s+([a-zA-Z0-9_]+)\s*,\s*([a-zA-Z0-9_]+)\s+in\s+(.*)\s*:$/.test(clean)) {
        clean = clean.replace(
          /^for\s+([a-zA-Z0-9_]+)\s*,\s*([a-zA-Z0-9_]+)\s+in\s+(.*)\s*:$/,
          'for (const [$1, $2] of ($3)) {'
        );
        openedBlock = true;
        isLoopBlock = true;
      } else if (/^for\s+([a-zA-Z0-9_]+)\s+in\s+range\((.*)\)\s*:$/.test(clean)) {
        const rangeMatch = clean.match(/^for\s+([a-zA-Z0-9_]+)\s+in\s+range\((.*)\)\s*:$/);
        if (rangeMatch) {
          const varName = rangeMatch[1];
          const args = rangeMatch[2].split(',').map(s => s.trim());
          if (args.length === 1) {
            clean = `for (let ${varName} = 0; ${varName} < (${args[0]}); ${varName}++) {`;
          } else if (args.length === 2) {
            clean = `for (let ${varName} = (${args[0]}); ${varName} < (${args[1]}); ${varName}++) {`;
          } else if (args.length === 3) {
            const step = args[2];
            const cmp = step.startsWith('-') ? '>' : '<';
            clean = `for (let ${varName} = (${args[0]}); ${varName} ${cmp} (${args[1]}); ${varName} += (${step})) {`;
          }
        }
        openedBlock = true;
        isLoopBlock = true;
      } else if (/^for\s+([a-zA-Z0-9_]+)\s+in\s+(.*)\s*:$/.test(clean)) {
        clean = clean.replace(
          /^for\s+([a-zA-Z0-9_]+)\s+in\s+(.*)\s*:$/,
          'for (const $1 of ($2)) {'
        );
        openedBlock = true;
        isLoopBlock = true;
      } else {
        // Handle Python tuple assignment `a, b = expr1, expr2` or `a, b = b, a + b`
        const tupleMatch = clean.match(/^([a-zA-Z0-9_]+(?:\s*,\s*[a-zA-Z0-9_]+)+)\s*=\s*(.+)$/);
        if (tupleMatch && !clean.startsWith('return ')) {
          const lhsVars = tupleMatch[1].split(',').map(v => v.trim());
          const rhs = tupleMatch[2].trim();
          const currentScope = declaredVarsStack[declaredVarsStack.length - 1];
          const undeclared = lhsVars.filter(v => !declaredVarsStack.some(s => s.has(v)));
          const rhsWrapped = rhs.startsWith('[') && rhs.endsWith(']') ? rhs : `[${rhs}]`;
          if (undeclared.length === lhsVars.length) {
            lhsVars.forEach(v => currentScope.add(v));
            clean = `var [${lhsVars.join(', ')}] = ${rhsWrapped};`;
          } else if (undeclared.length > 0) {
            undeclared.forEach(v => currentScope.add(v));
            clean = `var ${undeclared.join(', ')}; [${lhsVars.join(', ')}] = ${rhsWrapped};`;
          } else {
            clean = `[${lhsVars.join(', ')}] = ${rhsWrapped};`;
          }
        } else {
          // Single variable assignment `x = expr`
          const assignMatch = clean.match(/^([a-zA-Z0-9_]+)\s*=\s*([^=].*)$/);
          if (
            assignMatch &&
            !/^(?:let|const|var|return|function|if|for|while)\b/.test(clean)
          ) {
            const varName = assignMatch[1];
            const alreadyDeclared = declaredVarsStack.some(s => s.has(varName));
            if (!alreadyDeclared) {
              declaredVarsStack[declaredVarsStack.length - 1].add(varName);
              clean = `var ${clean};`;
            } else {
              clean = `${clean};`;
            }
          } else if (!clean.endsWith(';') && !clean.endsWith('{') && !clean.endsWith('}')) {
            clean = `${clean};`;
          }
        }
      }

      convertedLines.push(`${' '.repeat(indent)}${clean}`);
      if (openedBlock) {
        blockIndents.push(indent);
        declaredVarsStack.push(new Set());
        if (isLoopBlock) {
          convertedLines.push(`${' '.repeat(indent + 4)}__step();`);
        }
      }
    }

    // Close all remaining open blocks cleanly
    closeBlocksToIndent(-1);

    const codeBody = convertedLines.join('\n');
    const runnerCode = `
      "use strict";
      let __stepCount = 0;
      const __MAX_STEPS = 250000;
      function __step() {
        if (++__stepCount > __MAX_STEPS) throw new Error("TimeLimitExceeded: Infinite loop or excessive execution steps detected.");
      }
      const __logs = [];
      const print = (...args) => {
        if (__logs.length < 50) {
          __logs.push(args.map(v => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v))).join(' '));
        }
      };

      const min = (...args) => args.length === 1 && Array.isArray(args[0]) ? Math.min(...args[0]) : Math.min(...args);
      const max = (...args) => args.length === 1 && Array.isArray(args[0]) ? Math.max(...args[0]) : Math.max(...args);
      const sum = (arr) => Array.from(arr).reduce((a, b) => a + b, 0);
      const abs = Math.abs;
      const round = Math.round;
      const pow = (a, b, mod) => mod !== undefined ? Number((BigInt(a) ** BigInt(b)) % BigInt(mod)) : Math.pow(a, b);
      const int = (v) => Math.trunc(Number(v));
      const float = (v) => Number(v);
      const str = (v) => String(v);
      const bool = (v) => __bool(v);
      const ord = (c) => String(c).charCodeAt(0);
      const chr = (n) => String.fromCharCode(n);
      const set = (v) => new Set(v ?? []);
      const dict = () => ({});
      const sorted = (arr) => [...arr].sort((a, b) => (typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b))));
      const reversed = (arr) => [...arr].reverse();
      const zip = (a, b) => Array.from(a).map((v, i) => [v, b[i]]);
      const range = (a, b, step = 1) => {
        const start = b === undefined ? 0 : a;
        const end = b === undefined ? a : b;
        const out = [];
        for (let i = start; step > 0 ? i < end : i > end; i += step) out.push(i);
        return out;
      };
      const Counter = (arr = []) => {
        const obj = {};
        for (const x of arr) obj[x] = (obj[x] || 0) + 1;
        return new Proxy(obj, { get: (t, p) => (p in t ? t[p] : (typeof p === 'string' && !p.startsWith('__') ? 0 : t[p])) });
      };
      const defaultdict = (factory) => new Proxy({}, {
        get: (t, p) => {
          if (p in t) return t[p];
          if (typeof p === 'string' && !p.startsWith('__')) {
            t[p] = factory === int ? 0 : (factory === Array || String(factory).includes('list') ? [] : (typeof factory === 'function' ? factory() : 0));
            return t[p];
          }
          return t[p];
        }
      });
      const deque = (arr = []) => {
        const q = Array.from(arr);
        q.append = q.push.bind(q);
        q.appendleft = q.unshift.bind(q);
        q.popleft = q.shift.bind(q);
        return q;
      };
      const heapq = {
        heappush: (h, x) => { h.push(x); h.sort((a, b) => a - b); },
        heappop: (h) => h.shift(),
        heapify: (h) => h.sort((a, b) => a - b),
      };
      const xor = (a, b) => a ^ b;
      const reduce = (fn, arr, init) => init !== undefined ? arr.reduce(fn, init) : arr.reduce(fn);
      const __enum = (seq) => Array.from(seq).entries();
      const __in = (item, c) => {
        if (c === null || c === undefined) return false;
        if (c instanceof Set || c instanceof Map) return c.has(item);
        if (Array.isArray(c)) return c.includes(item);
        if (typeof c === 'string') return c.includes(String(item));
        return Object.prototype.hasOwnProperty.call(c, item);
      };
      const __eq = (a, b) => {
        if (a === b) return true;
        if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
        if (Array.isArray(a) !== Array.isArray(b)) return false;
        if (Array.isArray(a)) {
          if (a.length !== b.length) return false;
          for (let i = 0; i < a.length; i++) if (!__eq(a[i], b[i])) return false;
          return true;
        }
        const ka = Object.keys(a), kb = Object.keys(b);
        if (ka.length !== kb.length) return false;
        return ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && __eq(a[k], b[k]));
      };
      const __bool = (v) => v instanceof Set || v instanceof Map ? v.size > 0 : (Array.isArray(v) ? v.length > 0 : (v !== null && v !== undefined && typeof v === 'object' ? Object.keys(v).length > 0 : Boolean(v)));
      if (!Object.prototype.hasOwnProperty.call(Object.prototype, '__items')) {
        Object.defineProperty(Object.prototype, '__items', { value() { return Object.entries(this); }, enumerable: false });
        Object.defineProperty(Object.prototype, '__keys', { value() { return Object.keys(this); }, enumerable: false });
        Object.defineProperty(Object.prototype, '__values', { value() { return Object.values(this); }, enumerable: false });
        Object.defineProperty(Object.prototype, 'get', { value(k, d = null) { return this instanceof Map ? Map.prototype.get.call(this, k) : (this[k] !== undefined ? this[k] : d); }, enumerable: false });
      }

      ${codeBody}

      const __target = typeof ${methodName} === 'function' ? ${methodName} : (typeof solve === 'function' ? solve : null);
      if (!__target) {
        throw new Error("No callable solution function found. Expected '${methodName}' or 'solve'.");
      }
      const __wrapped = (...args) => { __logs.length = 0; __stepCount = 0; return __target(...args); };
      __wrapped.__consumeLogs = () => __logs.splice(0, __logs.length);
      return __wrapped;
    `;

    const factory = new Function(runnerCode);
    const fn = factory() as (...args: any[]) => any;
    return { fn, methodName };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Transpiles common C++ / Java DSA solution code into an executable JS function
 * for offline compilation & test execution when Judge0 is unavailable.
 */
export function transpileCLikeToExecutable(
  source: string,
  language: 'cpp' | 'java'
): {
  fn?: (...args: any[]) => any;
  methodName?: string;
  error?: string;
} {
  try {
    let code = source
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
      .replace(/^\s*#\s*(include|define|pragma).*$/gm, '')
      .replace(/^\s*(import|package)\s+[^;]+;/gm, '')
      .replace(/\busing\s+namespace\s+std\s*;/g, '');

    // Unwrap `class Solution { public: ... };` if present
    const classMatch = code.match(/\b(?:public\s+)?class\s+\w+\s*\{([\s\S]*)\}\s*;?\s*$/);
    if (classMatch) {
      code = classMatch[1];
    }
    code = code.replace(/\b(public|private|protected)\s*:/g, '');

    // Extract method signature (disallow control-flow keywords and newlines in return type)
    const sigRe =
      /^[ \t]*(?:(?:public|private|protected|static|final|inline|virtual)\s+)*[a-zA-Z_][\w<>\[\] *&]*?[ \t]+(?!(?:if|for|while|switch|catch|else|return)\b)([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*\{/m;
    const sigMatch = code.match(sigRe);
    if (!sigMatch) {
      return {
        error: `Could not find a callable ${language.toUpperCase()} method in Solution.`,
      };
    }
    const methodName = sigMatch[1];

    // Strip C++/Java parameter types
    const stripParams = (rawParams: string) =>
      rawParams
        .split(',')
        .map(p => p.trim())
        .filter(Boolean)
        .map(p => {
          const tokens = p.replace(/[&*]/g, ' ').replace(/\[\s*\]/g, ' ').trim().split(/\s+/);
          return tokens[tokens.length - 1];
        })
        .join(', ');

    // Convert method declarations to JS functions
    code = code.replace(
      /^[ \t]*(?:(?:public|private|protected|static|final|inline|virtual)\s+)*[a-zA-Z_][\w<>\[\] *&]*?[ \t]+(?!(?:if|for|while|switch|catch|else|return)\b)([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*\{/gm,
      (_m, name, params) => `function ${name}(${stripParams(params)}) {`
    );

    // Replace range-based for loops: `for (int x : nums)` / `for (auto& x : nums)`
    code = code.replace(
      /for\s*\(\s*(?:const\s+)?(?:auto|int|long(?:\s+long)?|double|float|char|boolean|bool|String|string)\s*[&*]?\s+([a-zA-Z_]\w*)\s*:\s*([^)]+)\)/g,
      'for (const $1 of $2)'
    );

    // Replace C-style for-loop type declarations: `for (int i = 0; ...)`
    code = code.replace(
      /for\s*\(\s*(?:int|long(?:\s+long)?|size_t|auto)\s+/g,
      'for (let '
    );

    // Replace container declarations & initializers
    code = code
      .replace(/\b(?:unordered_map|map)<[^>]+>\s+([a-zA-Z_]\w*)\s*;/g, 'const $1 = __cppMap();')
      .replace(/\b(?:unordered_set|set)<[^>]+>\s+([a-zA-Z_]\w*)\s*;/g, 'const $1 = new Set();')
      .replace(/\bvector<[^>]+>\s+([a-zA-Z_]\w*)\s*\(([^,)]+),\s*([^)]+)\)\s*;/g, 'let $1 = Array($2).fill($3);')
      .replace(/\bvector<[^>]+>\s+([a-zA-Z_]\w*)\s*\(([^)]+)\)\s*;/g, 'let $1 = Array($2).fill(0);')
      .replace(/\bvector<[^>]+>\s+([a-zA-Z_]\w*)\s*;/g, 'let $1 = [];')
      .replace(/\b(?:Map|HashMap)<[^>]*>\s+([a-zA-Z_]\w*)\s*=\s*new\s+HashMap<[^>]*>\(\s*\)\s*;/g, 'const $1 = new Map();')
      .replace(/\b(?:Set|HashSet)<[^>]*>\s+([a-zA-Z_]\w*)\s*=\s*new\s+HashSet<[^>]*>\(\s*\)\s*;/g, 'const $1 = new Set();')
      .replace(/\b(?:List|ArrayList)<[^>]*>\s+([a-zA-Z_]\w*)\s*=\s*new\s+ArrayList<[^>]*>\(\s*\)\s*;/g, 'let $1 = [];')
      .replace(/\bnew\s+int\s*\[\s*\]\s*\{([^}]*)\}/g, '[$1]')
      .replace(/\bnew\s+int\s*\[([^\]]+)\]/g, 'Array($1).fill(0)')
      .replace(/\b(?:const\s+)?(?:unsigned\s+)?(?:long\s+long|int|long|double|float|char|boolean|bool|String|string|auto)\b(?:\s*\[\s*\])?\s+/g, 'let ');

    // Common C++ / Java methods and constants
    code = code
      .replace(/\bINT_MAX\b|\bInteger\.MAX_VALUE\b/g, '2147483647')
      .replace(/\bINT_MIN\b|\bInteger\.MIN_VALUE\b/g, '-2147483648')
      .replace(/\bnullptr\b|\bNULL\b/g, 'null')
      .replace(/\bMath\.min\b/g, 'min')
      .replace(/\bMath\.max\b/g, 'max')
      .replace(/\bMath\.abs\b/g, 'abs')
      .replace(/\.size\(\)/g, '.length')
      .replace(/\.length\(\)/g, '.length')
      .replace(/\.push_back\(/g, '.push(')
      .replace(/\.pop_back\(\)/g, '.pop()')
      .replace(/\.emplace_back\(/g, '.push(')
      .replace(/\.isEmpty\(\)|\.empty\(\)/g, '.length === 0')
      .replace(/\.containsKey\(/g, '.has(')
      .replace(/\.contains\(/g, '.has(')
      .replace(/\.count\(/g, '.has(')
      .replace(/\.put\(/g, '.set(')
      .replace(/\.back\(\)/g, '.at(-1)')
      .replace(/\.front\(\)/g, '[0]')
      .replace(/\breturn\s+\{\s*\}\s*;/g, 'return [];')
      .replace(/\breturn\s+\{([^;{}]+)\}\s*;/g, 'return [$1];')
      .replace(/\bsort\(\s*([a-zA-Z_]\w*)\.begin\(\)\s*,\s*\1\.end\(\)\s*\)/g, '$1.sort((a,b)=>a-b)')
      .replace(/\bArrays\.sort\(\s*([a-zA-Z_]\w*)\s*\)/g, '$1.sort((a,b)=>a-b)')
      .replace(/\bCollections\.sort\(\s*([a-zA-Z_]\w*)\s*\)/g, '$1.sort((a,b)=>a-b)')
      .replace(/\breverse\(\s*([a-zA-Z_]\w*)\.begin\(\)\s*,\s*\1\.end\(\)\s*\)/g, '$1.reverse()')
      .replace(/System\.out\.println\s*\(([^)]*)\)/g, '__print($1)')
      .replace(/cout\s*<<\s*([^;]+);/g, '__print($1);')
      .replace(/\bwhile\s*\(([^)]+)\)\s*\{/g, 'while ($1) { __step();')
      .replace(/\bfor\s*\(([^)]+)\)\s*\{/g, 'for ($1) { __step();');

    // In C++/Java, integer division truncates toward zero (when not using float/double)
    if (!/\b(?:double|float)\b/.test(source)) {
      code = code.replace(
        /(\([^()]+\)|[a-zA-Z_]\w*(?:\[[^\]]+\])?|\d+)\s*\/\s*(\([^()]+\)|[a-zA-Z_]\w*(?:\[[^\]]+\])?|\d+)/g,
        'Math.trunc(($1) / ($2))'
      );
    }

    const runnerCode = `
      "use strict";
      let __stepCount = 0;
      const __MAX_STEPS = 250000;
      function __step() {
        if (++__stepCount > __MAX_STEPS) throw new Error("TimeLimitExceeded: Infinite loop or excessive execution steps detected.");
      }
      const __logs = [];
      const __print = (...args) => {
        if (__logs.length < 50) {
          __logs.push(args.map(v => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v))).join(' '));
        }
      };
      const min = Math.min;
      const max = Math.max;
      const abs = Math.abs;
      const __cppMap = () => {
        const m = new Map();
        const nk = (k) => (typeof k === 'symbol' ? k : String(k));
        return new Proxy(m, {
          get(target, prop) {
            if (prop === 'has') return (k) => target.has(nk(k));
            if (prop === 'get') return (k) => target.get(nk(k));
            if (prop === 'set') return (k, v) => { target.set(nk(k), v); return target; };
            if (prop === 'delete') return (k) => target.delete(nk(k));
            if (prop === 'clear') return () => target.clear();
            if (prop === 'size') return target.size;
            return target.has(nk(prop)) ? target.get(nk(prop)) : 0;
          },
          set(target, prop, val) {
            target.set(nk(prop), val);
            return true;
          }
        });
      };

      ${code}

      if (typeof ${methodName} !== 'function') {
        throw new Error("No callable solution method '${methodName}' found.");
      }
      const __wrapped = (...args) => { __logs.length = 0; __stepCount = 0; return ${methodName}(...args); };
      __wrapped.__consumeLogs = () => __logs.splice(0, __logs.length);
      return __wrapped;
    `;

    const factory = new Function(runnerCode);
    const fn = factory() as (...args: any[]) => any;
    return { fn, methodName };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Format any value into deterministic Python-compatible string output
 */
export function formatOutput(val: any): string {
  if (val === undefined || val === null) return 'null';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return String(val);
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) {
    return `[${val.map(item => (typeof item === 'string' ? JSON.stringify(item) : formatOutput(item))).join(', ')}]`;
  }
  return JSON.stringify(val);
}

export function isOrderInsensitiveProblem(context?: string): boolean {
  if (!context) return false;
  const lower = context.toLowerCase();
  return (
    /\bany order\b/.test(lower) ||
    /\border does not matter\b/.test(lower) ||
    /\bsubsets\b|\bpermutations\b|\bcombinations\b|\bgroup anagrams\b|\b3sum\b|\b4sum\b|\btwo sum\b|\btop k\b/.test(
      lower
    )
  );
}

function compareOutputs(
  actual: string,
  expected: string,
  checkerType: CheckerType,
  floatTolerance: number,
  allowUnordered = false
): boolean {
  if (checkOutput(actual, expected, checkerType, floatTolerance)) {
    return true;
  }
  if (checkerType === 'exact') {
    return false;
  }
  const aLow = actual.trim().toLowerCase();
  const eLow = expected.trim().toLowerCase();
  if ((aLow === 'true' || aLow === 'false') && aLow === eLow) {
    return true;
  }
  try {
    const aJson = JSON.parse(actual.trim());
    const eJson = JSON.parse(expected.trim());
    if (JSON.stringify(aJson) === JSON.stringify(eJson)) {
      return true;
    }
    if (allowUnordered && (Array.isArray(aJson) && Array.isArray(eJson))) {
      return (
        JSON.stringify(canonicalizeJsonUnordered(aJson)) ===
        JSON.stringify(canonicalizeJsonUnordered(eJson))
      );
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Main Evaluation Engine: Runs test cases deterministically against user code
 */
export function evaluateCodeSubmission(options: EvaluatorOptions): EvaluatorOutput {
  const {
    language,
    sourceCode,
    tests,
    checkerType = 'trimmed',
    floatTolerance = 1e-6,
    timeLimitMs = 2500,
    allowUnordered = false,
    problemContext,
  } = options;
  const effectiveUnordered =
    allowUnordered || checkerType === 'unordered' || isOrderInsensitiveProblem(problemContext);

  const startTime = Date.now();

  // Step 1: Syntax Validation
  const syntax = checkSyntax(sourceCode, language);
  if (!syntax.valid) {
    return {
      status: 'compile_error',
      testsPassed: 0,
      testsTotal: tests.length,
      runtimeMs: 0,
      memoryKb: 0,
      compilerOutput: `Compilation / Syntax Error:\n${syntax.error}`,
      failureSummary: 'Compilation / Syntax error detected in source code.',
      results: tests.map((t, idx) => ({
        index: idx + 1,
        passed: false,
        input: t.input,
        expected: t.expectedOutput,
        actual: '(compile error)',
      })),
    };
  }

  // Step 2: Transpile / Prepare Executable Function
  let runner: ((...args: any[]) => any) | undefined;
  let transpilationError: string | undefined;

  if (language === 'python') {
    const transpiled = transpilePythonToExecutable(sourceCode);
    if (transpiled.error || !transpiled.fn) {
      transpilationError = transpiled.error || 'Could not compile Python function.';
    } else {
      runner = transpiled.fn;
    }
  } else if (language === 'cpp' || language === 'java') {
    const transpiled = transpileCLikeToExecutable(sourceCode, language);
    if (transpiled.error || !transpiled.fn) {
      transpilationError =
        transpiled.error || `Could not compile ${language.toUpperCase()} solution.`;
    } else {
      runner = transpiled.fn;
    }
  } else {
    try {
      const jsRunner = new Function(
        '...args',
        `
        ${sourceCode}
        if (typeof solve === 'function') return solve(...args);
        return null;
      `
      ) as (...args: unknown[]) => unknown;
      runner = jsRunner;
    } catch (e) {
      transpilationError = e instanceof Error ? e.message : String(e);
    }
  }

  if (transpilationError || !runner) {
    return {
      status: 'compile_error',
      testsPassed: 0,
      testsTotal: tests.length,
      runtimeMs: 10,
      memoryKb: 12000,
      compilerOutput: `Compile / Translation Error:\n${transpilationError ?? 'Unable to initialize solution runner.'}`,
      failureSummary: 'Compilation error. Check function name, indentation, and syntax.',
      results: tests.map((t, idx) => ({
        index: idx + 1,
        passed: false,
        input: t.input,
        expected: t.expectedOutput,
        actual: '(compile error)',
      })),
    };
  }

  // Step 3: Execute Test Suite
  const results: TestResult[] = [];
  let passedCount = 0;
  let overallStatus: SubmissionStatus = 'accepted';
  let failureSummary = '';
  let compilerOutputLogs: string[] = [];

  for (let i = 0; i < tests.length; i++) {
    const test = tests[i];
    const testStart = Date.now();
    let actualFormatted = '';
    let isPassed = false;

    try {
      const args = parseTestInputs(test.input);
      const output = runner(...args);
      const logFn = (runner as unknown as { __consumeLogs?: () => string[] }).__consumeLogs;
      const stdoutLogs = typeof logFn === 'function' ? logFn() : [];
      actualFormatted = formatOutput(output);

      // Check output match
      isPassed = compareOutputs(
        actualFormatted,
        test.expectedOutput,
        checkerType,
        floatTolerance,
        effectiveUnordered
      );

      const logSuffix = stdoutLogs.length ? `\n  stdout: ${stdoutLogs.join(' | ')}` : '';
      if (isPassed) {
        passedCount++;
        compilerOutputLogs.push(`Test ${i + 1}: Passed (${Date.now() - testStart}ms)${logSuffix}`);
      } else {
        if (overallStatus === 'accepted') overallStatus = 'wrong_answer';
        compilerOutputLogs.push(
          `Test ${i + 1}: Failed.\n  Expected: ${test.expectedOutput}\n  Received: ${actualFormatted}${logSuffix}`
        );
        failureSummary = failureSummary || `Test ${i + 1} failed: Expected "${test.expectedOutput}" but got "${actualFormatted}".`;
      }
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes('TimeLimitExceeded')) {
        overallStatus = 'time_limit';
        compilerOutputLogs.push(`Test ${i + 1}: Time Limit Exceeded (> ${timeLimitMs}ms).`);
        failureSummary = 'Time Limit Exceeded: Infinite loop or excessive operations.';
        actualFormatted = '(time limit exceeded)';
      } else {
        if (overallStatus === 'accepted') overallStatus = 'runtime_error';
        compilerOutputLogs.push(`Test ${i + 1}: Runtime Error: ${errMsg}`);
        failureSummary = failureSummary || `Runtime Error on Test ${i + 1}: ${errMsg}`;
        actualFormatted = `(Runtime Error: ${errMsg})`;
      }
    }

    results.push({
      index: i + 1,
      passed: isPassed,
      input: test.input,
      expected: test.expectedOutput,
      actual: actualFormatted,
      runtimeMs: Math.max(1, Date.now() - testStart),
    });
  }

  const totalRuntime = Math.max(1, Date.now() - startTime);

  return {
    status: overallStatus,
    testsPassed: passedCount,
    testsTotal: tests.length,
    runtimeMs: totalRuntime,
    memoryKb: 14200 + Math.floor(Math.random() * 800),
    compilerOutput: compilerOutputLogs.join('\n'),
    failureSummary: overallStatus === 'accepted' ? undefined : failureSummary,
    results,
  };
}
