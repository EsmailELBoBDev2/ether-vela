import type { CalendarEvent, CalendarFilter, Feature } from '@vela/protocol/types';
import { calendarDay } from './i18n/date';

export type CalendarView = 'month' | 'week';

export const DAY = 86_400_000;
export const CALENDAR_MAX_DAYS = 42;
export const CALENDAR_FILTERS = { all: 'calendar.all', mine: 'calendar.mine', picks: 'calendar.picks' } as const satisfies Record<CalendarFilter, string>;

export function offersCalendar(kind: string, feature: Feature | undefined): boolean {
  return kind === 'ether' && feature?.available === true;
}

export function calendarToday(now: number, timezone: string): string {
  return dayKey(calendarDay(now, timezone));
}

export function dayKey(day: number): string {
  return new Date(day).toISOString().slice(0, 10);
}

export function parseDay(date: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN;
  const time = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(time) && dayKey(time) === date ? time : NaN;
}

export function calendarRangeValid(start: string, end: string): boolean {
  const span = (parseDay(end) - parseDay(start)) / DAY + 1;
  return span >= 1 && span <= CALENDAR_MAX_DAYS;
}

function weekStart(day: number, firstDay: number): number {
  return day - ((new Date(day).getUTCDay() - firstDay + 7) % 7) * DAY;
}

function monthStart(day: number, offset = 0): number {
  const date = new Date(day);
  date.setUTCDate(1);
  return date.setUTCMonth(date.getUTCMonth() + offset);
}

export function calendarWindow(anchor: string, view: CalendarView, firstDay: number) {
  const date = parseDay(anchor);
  const first = view === 'month' ? monthStart(date) : date;
  const last = view === 'month' ? monthStart(date, 1) - DAY : date;
  const start = weekStart(first, firstDay);
  const end = weekStart(last, firstDay) + 6 * DAY;
  const days = Array.from({ length: (end - start) / DAY + 1 }, (_, index) => dayKey(start + index * DAY));
  return { start: dayKey(start), end: dayKey(end), days };
}

export function stepCalendar(anchor: string, view: CalendarView, step: -1 | 1): string {
  const day = parseDay(anchor);
  return dayKey(view === 'month' ? monthStart(day, step) : day + step * 7 * DAY);
}

// Sunday-first territories from Unicode CLDR weekData. The fallback uses Monday elsewhere.
const sundayFirstRegions = new Set((
  'AG AS BD BR BS BT BW BZ CA CO DM DO ET GT GU HK HN ID IL IN IS JM JP KE KH KR LA ' +
  'MH MM MO MT MX MZ NI NP PA PE PH PK PR PT PY SA SG SV TH TT TW UM US VE VI WS YE ZA ZW'
).split(' '));

export function calendarFirstDay(locale: string): number {
  try {
    if (typeof Intl.Locale === 'function') {
      type WeekLocale = { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
      const local = new Intl.Locale(locale) as WeekLocale;
      const firstDay = local.getWeekInfo?.().firstDay ?? local.weekInfo?.firstDay;
      if (firstDay !== undefined) return firstDay % 7;
    }
  } catch { /* Use the region in the format locale. */ }
  const region = /^[a-z]{2,8}(?:-[a-z]{4})?-([a-z]{2}|\d{3})(?=-|$)/i.exec(locale)?.[1]?.toUpperCase();
  return region && sundayFirstRegions.has(region) ? 0 : 1;
}

/** The same select payload Home uses for series and season detail. */
export function calendarEventTarget(event: Pick<CalendarEvent, 'kind' | 'title' | 'show'>): string {
  const { title, show } = event;
  if (title.kind === 'season') {
    const series = show?.id ?? title.showId;
    if (series) return `${title.id}|season||${series}`;
  }
  if (event.kind === 'episode' && show) return `${show.id}|show`;
  return `${title.id}|${title.kind}`;
}
