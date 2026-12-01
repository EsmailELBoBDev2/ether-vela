import { localeContext, msg } from './i18n';
import { calendarDay, dateText } from './i18n/date';

function parseDate(value?: string): Date | undefined {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return date;
}

/** Ether supplies a calendar date. The title is available on that day in the viewer's zone. */
export function isUnreleased(value?: string, now = new Date(), timeZone = localeContext().timeZone): boolean {
  const release = parseDate(value);
  return !!release && release.getTime() > calendarDay(now.getTime(), timeZone);
}

function formatReleaseDate(value?: string): string {
  const date = parseDate(value);
  return date ? dateText(localeContext().formatLocale, { timeZone: 'UTC', month: 'short', day: 'numeric' }, date.getTime()) : '';
}

export function releaseLabel(value?: string): string {
  return isUnreleased(value) ? msg('release.outOn', { date: formatReleaseDate(value) }) : '';
}

export function unreleasedMessage(value?: string): string {
  const date = formatReleaseDate(value);
  return date ? msg('release.comesOutOn', { date }) : msg('release.unreleased');
}
