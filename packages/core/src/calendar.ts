import type { CalendarEvent, CalendarFilter, Feature } from '../../protocol/types';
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

export function calendarFirstDay(locale: string): number {
  try {
    type WeekLocale = { getWeekInfo?(): { firstDay: number }; weekInfo?: { firstDay: number } };
    const local = new Intl.Locale(locale) as WeekLocale;
    return (local.getWeekInfo?.().firstDay ?? local.weekInfo?.firstDay ?? 1) % 7;
  } catch {
    return 1;
  }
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
