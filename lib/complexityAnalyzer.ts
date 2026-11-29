import type { SupportedLanguage } from '../types/problem';

export interface ComplexityReport {
  detectedTimeComplexity: string;
  expectedTimeComplexity: string;
  detectedSpaceComplexity: string;
  expectedSpaceComplexity: string;
  isOptimalTime: boolean;
  isOptimalSpace: boolean;
  timeComplexityFeedback: string;
  spaceComplexityFeedback: string;
  loopNestingDepth: number;
  hasRecursion: boolean;
  hasAuxiliaryMemory: boolean;
}

/**
 * Standardize Big-O strings for comparison (e.g., 'o(n^2)' -> 'O(N²)')
 */
export function normalizeComplexity(val?: string): string {
  if (!val) return 'O(1)';
  const cleaned = val
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/\^2/g, '²')
    .replace(/\^3/g, '³');
  if (cleaned.startsWith('O(')) return cleaned;
  return `O(${cleaned})`;
}

/**
 * Rank complexity for comparison (higher = worse)
 */
const COMPLEXITY_ORDER: Record<string, number> = {
  'O(1)': 1,
  'O(LOGN)': 2,
  'O(LOG N)': 2,
  'O(N)': 3,
  'O(NLOGN)': 4,
  'O(N LOG N)': 4,
  'O(N²)': 5,
  'O(N^2)': 5,
  'O(N*M)': 5,
  'O(N³)': 6,
  'O(N^3)': 6,
  'O(2^N)': 7,
  'O(2ᴺ)': 7,
  'O(N!)': 8,
  'O(V+E)': 3.5,
  'O(V + E)': 3.5,
};

function getComplexityRank(c: string): number {
  const norm = normalizeComplexity(c)
    .replace(/\s+/g, '')
    .toUpperCase();
  return COMPLEXITY_ORDER[norm] ?? 3;
}

/**
 * Analyze source code structure to detect Time and Space Complexity
 */
export function analyzeComplexity(
  sourceCode: string,
  language: SupportedLanguage = 'python',
  expectedTime: string = 'O(n)',
  expectedSpace: string = 'O(1)',
  runtimeSteps?: number
): ComplexityReport {
  const code = sourceCode || '';

  // Remove comments and string literals for accurate structural analysis
  const sanitized = code
    .replace(/#.*$/gm, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/""".*?"""/gs, '')
    .replace(/'''.*?'''/gs, '')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");

  const lines = sanitized.split('\n');

  let maxLoopDepth = 0;
  let currentLoopDepth = 0;
  const indentStack: number[] = [];

  let hasBinaryStep = false;
  let hasSorting = false;
  let hasHeap = false;
  let hasRecursion = false;
  let hasMemoization = false;
  let hasHashMapOrSet = false;
  let hasDynamicProgrammingTable = false;
  let hasAuxiliaryArray = false;
  let hasGraphAdjacency = false;

  // Check for common patterns across all lines
  if (/sorted\(|\.sort\(|std::sort|Arrays\.sort|Collections\.sort/i.test(sanitized)) {
    hasSorting = true;
  }
  if (/heapq|PriorityQueue|priority_queue|heappush|heappop/i.test(sanitized)) {
    hasHeap = true;
  }
  if (/memo|@lru_cache|@cache|cache\s*=|memo\[/i.test(sanitized)) {
    hasMemoization = true;
  }
  if (
    /(\/\/\s*2|>>\s*1|\/\s*2|mid\s*=\s*(?:left\s*\+\s*right|\(left\s*\+\s*right\)|left\s*\+\s*\(right\s*-\s*left\))\s*\/\/\s*2|left\s*=\s*mid\s*\+\s*1|right\s*=\s*mid\s*-\s*1)/i.test(
      sanitized
    )
  ) {
    hasBinaryStep = true;
  }
  if (
    /(\bseen\b|\bdict\(\)|\bset\(\)|{[^}]*:|unordered_map|unordered_set|HashMap|HashSet|defaultdict|Counter)/i.test(
      sanitized
    )
  ) {
    hasHashMapOrSet = true;
  }
  if (
    /(?:dp\s*=\s*\[|dp\s*=\s*\{|vector<vector<|int\[\]\[\]|\[\[.*?\]\s*for\s+_)/i.test(
      sanitized
    )
  ) {
    hasDynamicProgrammingTable = true;
  }
  if (
    /(\[\s*0\s*\]\s*\*\s*|\bnew\s+int\[|vector<int>|ArrayList|\[\]\s*for\s+)/i.test(
      sanitized
    )
  ) {
    hasAuxiliaryArray = true;
  }
  if (/(?:adj\s*=\s*|indegree|graph\[|prerequisites|adj\[)/i.test(sanitized)) {
    hasGraphAdjacency = true;
  }

  // Detect recursion by function name self-call
  const funcDefs = sanitized.match(
    /(?:def\s+([a-zA-Z0-9_]+)|([a-zA-Z0-9_]+)\s*\([^)]*\)\s*\{)/g
  );
  if (funcDefs) {
    for (const def of funcDefs) {
      const match = def.match(/(?:def\s+([a-zA-Z0-9_]+)|([a-zA-Z0-9_]+)\s*\()/);
      const name = match ? match[1] || match[2] : '';
      if (
        name &&
        !['for', 'while', 'if', 'else', 'elif', 'switch'].includes(name)
      ) {
        const regex = new RegExp(`\\b${name}\\s*\\(`, 'g');
        const count = (sanitized.match(regex) || []).length;
        if (count > 1) {
          hasRecursion = true;
          break;
        }
      }
    }
  }

  // Python indent-based and C++/Java brace-based loop depth analysis
  let braceDepth = 0;
  let loopBraceDepths: number[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Track braces
    const openBraces = (line.match(/\{/g) || []).length;
    const closeBraces = (line.match(/\}/g) || []).length;

    const isLoop =
      /^(?:for\b|while\b)/.test(trimmed) ||
      /\bfor\s*\([^;]+;[^;]+;[^)]*\)/.test(trimmed) ||
      /\bwhile\s*\([^)]*\)/.test(trimmed);

    if (language === 'python') {
      const indent = line.search(/\S/);
      if (indent !== -1) {
        while (
          indentStack.length > 0 &&
          indent <= indentStack[indentStack.length - 1]
        ) {
          indentStack.pop();
        }
        if (isLoop) {
          indentStack.push(indent);
          currentLoopDepth = indentStack.length;
          maxLoopDepth = Math.max(maxLoopDepth, currentLoopDepth);
        }
      }
    } else {
      // C++ / Java
      if (isLoop) {
        loopBraceDepths.push(braceDepth);
        currentLoopDepth = loopBraceDepths.length;
        maxLoopDepth = Math.max(maxLoopDepth, currentLoopDepth);
      }
      braceDepth += openBraces - closeBraces;
      loopBraceDepths = loopBraceDepths.filter(d => d < braceDepth);
    }
  }

  // Determine detected Time Complexity
  let detectedTime = 'O(1)';

  if (hasGraphAdjacency) {
    detectedTime = 'O(V + E)';
  } else if (hasRecursion) {
    if (hasMemoization) {
      detectedTime = 'O(N)';
    } else if (hasBinaryStep) {
      detectedTime = 'O(log N)';
    } else {
      // Unmemoized branching recursion
      const isDivideAndConquer = /mid|merge/i.test(sanitized);
      detectedTime = isDivideAndConquer ? 'O(N log N)' : 'O(2^N)';
    }
  } else if (maxLoopDepth >= 3) {
    detectedTime = 'O(N³)';
  } else if (maxLoopDepth === 2) {
    // Check if inner loop is logarithmic
    if (hasBinaryStep) {
      detectedTime = 'O(N log N)';
    } else {
      detectedTime = 'O(N²)';
    }
  } else if (maxLoopDepth === 1) {
    if (hasSorting) {
      detectedTime = 'O(N log N)';
    } else if (hasHeap) {
      detectedTime = 'O(N log K)';
    } else if (hasBinaryStep) {
      detectedTime = 'O(log N)';
    } else {
      detectedTime = 'O(N)';
    }
  } else if (hasSorting) {
    detectedTime = 'O(N log N)';
  } else if (hasBinaryStep) {
    detectedTime = 'O(log N)';
  } else {
    detectedTime = 'O(1)';
  }

  // Determine detected Space Complexity
  let detectedSpace = 'O(1)';

  if (hasGraphAdjacency) {
    detectedSpace = 'O(V + E)';
  } else if (hasDynamicProgrammingTable) {
    detectedSpace = /\[\[/i.test(sanitized) ? 'O(N²)' : 'O(N)';
  } else if (hasHashMapOrSet || hasAuxiliaryArray) {
    detectedSpace = 'O(N)';
  } else if (hasRecursion) {
    detectedSpace = hasBinaryStep ? 'O(log N)' : 'O(N)';
  } else {
    detectedSpace = 'O(1)';
  }

  // Normalize expected
  const expTimeNorm = normalizeComplexity(expectedTime);
  const expSpaceNorm = normalizeComplexity(expectedSpace);
  const detTimeNorm = normalizeComplexity(detectedTime);
  const detSpaceNorm = normalizeComplexity(detectedSpace);

  const detTimeRank = getComplexityRank(detectedTime);
  const expTimeRank = getComplexityRank(expectedTime);
  const isOptimalTime = detTimeRank <= expTimeRank;

  const detSpaceRank = getComplexityRank(detectedSpace);
  const expSpaceRank = getComplexityRank(expectedSpace);
  const isOptimalSpace = detSpaceRank <= expSpaceRank;

  // Generate actionable feedback
  let timeFeedback = '';
  if (isOptimalTime) {
    timeFeedback = `Optimal Time Complexity ${detTimeNorm} verified!`;
  } else if (detTimeNorm.includes('²') || detTimeNorm.includes('^2')) {
    timeFeedback = `Detected ${detTimeNorm} time complexity due to nested loops. Target is ${expTimeNorm}. Hint: Use a Hash Map, Two Pointers, or Prefix Sums to avoid quadratic nesting.`;
  } else if (detTimeNorm.includes('2^N')) {
    timeFeedback = `Detected exponential time ${detTimeNorm}. Target is ${expTimeNorm}. Hint: Use memoization or dynamic programming to cache recurring subproblems.`;
  } else {
    timeFeedback = `Detected ${detTimeNorm} time complexity. Target complexity is ${expTimeNorm}.`;
  }

  let spaceFeedback = '';
  if (isOptimalSpace) {
    spaceFeedback = `Optimal Space Complexity ${detSpaceNorm} verified!`;
  } else if (detSpaceNorm === 'O(N)' && expSpaceNorm === 'O(1)') {
    spaceFeedback = `Detected ${detSpaceNorm} space from auxiliary data structures. Target is ${expSpaceNorm}. Hint: Try modifying in-place with pointers.`;
  } else {
    spaceFeedback = `Detected ${detSpaceNorm} space complexity. Target is ${expSpaceNorm}.`;
  }

  return {
    detectedTimeComplexity: detTimeNorm,
    expectedTimeComplexity: expTimeNorm,
    detectedSpaceComplexity: detSpaceNorm,
    expectedSpaceComplexity: expSpaceNorm,
    isOptimalTime,
    isOptimalSpace,
    timeComplexityFeedback: timeFeedback,
    spaceComplexityFeedback: spaceFeedback,
    loopNestingDepth: maxLoopDepth,
    hasRecursion,
    hasAuxiliaryMemory: hasHashMapOrSet || hasDynamicProgrammingTable || hasAuxiliaryArray,
  };
}
