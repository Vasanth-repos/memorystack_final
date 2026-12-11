export type CheckerType = 'exact' | 'trimmed' | 'token' | 'float_tolerance' | 'unordered';

export function canonicalizeJsonUnordered(value: unknown): unknown {
  if (Array.isArray(value)) {
    const normalized = value.map(canonicalizeJsonUnordered);
    return normalized.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  if (value !== null && typeof value === 'object') {
    const sortedObj: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sortedObj[key] = canonicalizeJsonUnordered((value as Record<string, unknown>)[key]);
    }
    return sortedObj;
  }
  return value;
}

export function checkOutput(
  actual: string,
  expected: string,
  type: CheckerType,
  tolerance = 1e-6
): boolean {
  if (type === 'trimmed') return actual.trim() === expected.trim();
  if (type === 'token') {
    return actual.trim().split(/\s+/).join(' ') === expected.trim().split(/\s+/).join(' ');
  }
  if (type === 'float_tolerance') {
    const a = Number(actual.trim());
    const e = Number(expected.trim());
    return Number.isFinite(a) && Number.isFinite(e) && Math.abs(a - e) <= tolerance;
  }
  if (type === 'unordered') {
    if (actual.trim() === expected.trim()) return true;
    try {
      const aJson = JSON.parse(actual.trim());
      const eJson = JSON.parse(expected.trim());
      return (
        JSON.stringify(canonicalizeJsonUnordered(aJson)) ===
        JSON.stringify(canonicalizeJsonUnordered(eJson))
      );
    } catch {
      const aTokens = actual.trim().split(/\s+/).sort().join(' ');
      const eTokens = expected.trim().split(/\s+/).sort().join(' ');
      return aTokens === eTokens;
    }
  }
  return actual === expected;
}
