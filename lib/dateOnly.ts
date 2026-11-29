const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export function getDeviceTimeZone(): string {
  try {
    const envTz = process.env.EXPO_PUBLIC_APP_TIME_ZONE?.trim();
    if (envTz) return envTz;
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved && typeof resolved === 'string') return resolved;
  } catch {
    // Fallback below
  }
  return 'Asia/Kolkata';
}

export function todayInTimeZone(timeZone = getDeviceTimeZone()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const get = (t: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === t)?.value;
    const y = get('year');
    const m = get('month');
    const d = get('day');
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback below if Intl locale/timezone throws on older Android WebView/Hermes
  }
  return new Date().toISOString().slice(0, 10);
}

export function isDateOnly(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}
