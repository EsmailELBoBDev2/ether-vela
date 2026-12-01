const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const MINUTE_ALIGNED_ZONES_SINCE = Date.UTC(1973, 0, 1);
const FORMATTER_LIMIT = 24;
const RESULT_LIMIT = 1_024;
const formatters = new Map<string, { format: Intl.DateTimeFormat; label: Intl.DateTimeFormat['format'] }>();
const results = new Map<string, string | readonly Intl.DateTimeFormatPart[]>();

function retain<K, V>(cache: Map<K, V>, key: K, value: V, limit: number): V {
  cache.set(key, value);
  if (cache.size > limit) cache.delete(cache.keys().next().value!);
  return value;
}

/** Cache minute-or-coarser labels and fields. A local midnight can fall inside a UTC day,
 * so only UTC date-only formats share a full UTC day's result. */
export function dateText(locale: string, options: Intl.DateTimeFormatOptions, at: number, precision?: 'day' | 'minute', mode?: 'label'): string;
export function dateText(locale: string, options: Intl.DateTimeFormatOptions, at: number, precision: 'day' | 'minute', mode: 'parts'): readonly Intl.DateTimeFormatPart[] | undefined;
export function dateText(locale: string, options: Intl.DateTimeFormatOptions, at: number, precision = 'day', mode = 'label'): string | readonly Intl.DateTimeFormatPart[] | undefined {
  if (mode === 'parts' && typeof Intl.DateTimeFormat.prototype.formatToParts !== 'function') return undefined;
  const key = JSON.stringify([locale, options]);
  // Some historical zone offsets include seconds. Use the original instant for those dates.
  const bucket = precision === 'day' && options.timeZone === 'UTC' ? Math.floor(at / DAY_MS)
    : at >= MINUTE_ALIGNED_ZONES_SINCE ? Math.floor(at / MINUTE_MS) : at;
  const resultKey = `${key}|${mode}|${precision}|${bucket}`;
  const cached = results.get(resultKey);
  if (cached !== undefined) return cached;
  let formatter = formatters.get(key);
  if (!formatter) {
    const format = new Intl.DateTimeFormat(locale, options);
    formatter = retain(formatters, key, { format, label: format.format }, FORMATTER_LIMIT);
  }
  const result = mode === 'parts' ? formatter.format.formatToParts?.(at) : formatter.label(at);
  return result === undefined ? undefined : retain(results, resultKey, result, RESULT_LIMIT);
}

const calendarOptions = { year: 'numeric', month: '2-digit', day: '2-digit' } as const;

/** The viewer's calendar date expressed as UTC midnight so day arithmetic ignores DST. */
export function calendarDay(at: number, timeZone: string): number {
  if (!Number.isFinite(at)) return NaN;
  const formatted = dateText('en-US', { ...calendarOptions, timeZone }, at);
  const match = /^(\d+)\D+(\d+)\D+(\d+)$/.exec(formatted);
  if (!match) return NaN;
  const date = new Date(0);
  date.setUTCFullYear(Number(match[3]), Number(match[1]) - 1, Number(match[2]));
  return date.getTime();
}
