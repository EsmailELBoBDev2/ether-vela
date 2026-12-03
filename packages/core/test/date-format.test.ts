import { expect, test } from 'bun:test';
import { calendarDay, dateText } from '../src/i18n/date';

test('minute results reuse a formatter until the label actually changes', () => {
  const original = Intl.DateTimeFormat.prototype.formatToParts;
  const calls: Intl.DateTimeFormat[] = [];
  Intl.DateTimeFormat.prototype.formatToParts = function (at) {
    calls.push(this);
    return original.call(this, at);
  };
  try {
    const options = { timeZone: 'Asia/Kathmandu', hour: 'numeric', minute: 'numeric' } as const;
    const now = Date.parse('2026-12-01T12:00:00Z');
    const first = dateText('en-GB', options, now + 567, 'minute', 'parts');
    expect(dateText('en-GB', options, now + 59_999, 'minute', 'parts')).toBe(first);
    expect(dateText('en-GB', options, now + 60_000, 'minute', 'parts')).not.toEqual(first);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toBe(calls[1]);
  } finally {
    Intl.DateTimeFormat.prototype.formatToParts = original;
  }
});

test('UTC day labels are distinct from labels in the viewer’s zone', () => {
  const options = { timeZone: 'UTC', weekday: 'short', day: 'numeric' } as const;
  const start = Date.parse('2026-12-01T00:00:00Z');
  const first = dateText('en-GB', options, start, 'day', 'parts');
  expect(dateText('en-GB', options, start + 86_399_999, 'day', 'parts')).toBe(first);
  expect(dateText('en-GB', options, start + 86_400_000, 'day', 'parts')).not.toEqual(first);
  expect(calendarDay(start, 'America/Toronto')).toBe(start - 86_400_000);
  expect(calendarDay(start + 5 * 3_600_000 - 1, 'America/Toronto')).toBe(start - 86_400_000);
  expect(calendarDay(start + 5 * 3_600_000, 'America/Toronto')).toBe(start);
});

test('minute results are evicted after a long stream of labels', () => {
  const options = { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' } as const;
  const start = Date.parse('2026-11-29T00:00:00Z');
  const first = dateText('en-AU', options, start, 'minute', 'parts');
  for (let minute = 1; minute <= 1_024; minute++) {
    dateText('en-AU', options, start + minute * 60_000, 'minute', 'parts');
  }
  const reloaded = dateText('en-AU', options, start, 'minute', 'parts');
  expect(reloaded).toEqual(first);
  expect(reloaded).not.toBe(first);
});
