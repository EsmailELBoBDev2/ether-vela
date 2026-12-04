import { describe, expect, test } from 'bun:test';
import { calendarEventTarget, calendarFirstDay, calendarRangeValid, calendarToday, calendarWindow, CALENDAR_FILTERS, offersCalendar, stepCalendar } from '../src/calendar';
import { msg } from '../src/i18n';
import type { ServerAdapter, ServerDescription } from '../src/adapter';
import { advertise } from '../src/adapter/advertise';

describe('Calendar date windows', () => {
  test('aligns a month to complete weeks and includes both endpoints', () => {
    const window = calendarWindow('2026-08-29', 'month', 1);
    expect(window.start).toBe('2026-07-27');
    expect(window.end).toBe('2026-09-06');
    expect(window.days).toHaveLength(42);
    expect(calendarRangeValid(window.start, window.end)).toBe(true);
    expect(calendarRangeValid(window.start, '2026-09-07')).toBe(false);
  });

  test('steps by month without overflowing a short month or new year', () => {
    expect(stepCalendar('2026-01-31', 'month', 1)).toBe('2026-02-01');
    expect(stepCalendar('2026-01-31', 'month', -1)).toBe('2025-12-01');
    expect(stepCalendar('2026-12-31', 'week', 1)).toBe('2027-01-07');
    expect(calendarRangeValid('2026-02-29', '2026-03-05')).toBe(false);
    expect(calendarRangeValid('2026-03-06', '2026-03-05')).toBe(false);
  });

  test('uses the local day on either side of midnight', () => {
    const instant = Date.parse('2026-12-02T00:30:00Z');
    expect(calendarToday(instant, 'America/Toronto')).toBe('2026-12-01');
    expect(calendarToday(instant, 'Pacific/Kiritimati')).toBe('2026-12-02');
  });

  test('covers seven civil days across both DST transitions', () => {
    const spring = Date.parse('2026-03-08T05:00:00Z');
    const fall = Date.parse('2026-11-01T04:00:00Z');
    expect(calendarToday(spring - 1, 'America/Toronto')).toBe('2026-03-07');
    expect(calendarToday(fall - 1, 'America/Toronto')).toBe('2026-10-31');
    expect(calendarWindow(calendarToday(spring, 'America/Toronto'), 'week', 0).days).toEqual([
      '2026-03-08', '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14',
    ]);
    expect(calendarWindow(calendarToday(fall, 'America/Toronto'), 'week', 1).days).toEqual([
      '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01',
    ]);
    expect(calendarFirstDay('en-US')).toBe(0);
    expect(calendarFirstDay('en-GB')).toBe(1);
  });
});

test('filter chips use the contract values', () => {
  expect(Object.entries(CALENDAR_FILTERS).map(([filter, label]) => [filter, msg(label)])).toEqual([
    ['all', 'All'], ['mine', 'My shows'], ['picks', 'Picks'],
  ]);
});

test('calendar uses the format locale region without Intl.Locale or native week info', () => {
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'Locale');
  Reflect.deleteProperty(Intl, 'Locale');
  try {
    expect(typeof Intl.Locale).toBe('undefined');
    for (const locale of ['en-US', 'fr-CA', 'ja-JP', 'pt-BR', 'es-MX', 'he-IL', 'zh-Hant-TW-u-nu-latn']) {
      expect(calendarFirstDay(locale)).toBe(0);
    }
    for (const locale of ['en-GB', 'fr-FR', 'en', 'en-x-us']) {
      expect(calendarFirstDay(locale)).toBe(1);
    }
    Object.defineProperty(Intl, 'Locale', { configurable: true, value: class {} });
    expect(calendarFirstDay('en-US')).toBe(0);
  } finally {
    if (descriptor) Object.defineProperty(Intl, 'Locale', descriptor);
    else Reflect.deleteProperty(Intl, 'Locale');
  }
});

test('only explicit Ether offers expose Calendar', () => {
  expect(offersCalendar('ether', { available: true })).toBe(true);
  expect(offersCalendar('ether', { available: false, reason: 'disabled_by_owner' })).toBe(false);
  expect(offersCalendar('ether', undefined)).toBe(false);
  for (const kind of ['plex', 'jellyfin', 'emby', 'silo']) {
    expect(offersCalendar(kind, { available: true })).toBe(false);
  }
});

test('episodes open the series and a premiere with no episode opens its season', () => {
  const show = { id: 'series', name: 'Series' };
  const title = { name: 'Release', summary: '', genres: [], artwork: [] };
  expect(calendarEventTarget({ kind: 'episode', title: { ...title, id: 'episode', kind: 'episode' }, show })).toBe('series|show');
  expect(calendarEventTarget({ kind: 'episode', title: { ...title, id: 'season', kind: 'season' }, show })).toBe('season|season||series');
  expect(calendarEventTarget({ kind: 'movie', title: { ...title, id: 'movie', kind: 'movie' } })).toBe('movie|movie');
});

test('advertisement preserves the Calendar offer only on an adapter implementing it', () => {
  const ether = { calendar: async () => ({ events: [] }) } as unknown as ServerAdapter;
  const other = {} as ServerAdapter;
  const available = { available: true };
  const disabled = { available: false, reason: 'disabled_by_owner' };
  const features = (calendar?: typeof available) => ({ features: { calendar } } as ServerDescription);
  expect(advertise(ether, features(available)).features.calendar).toEqual(available);
  expect(advertise(ether, features(disabled)).features.calendar).toEqual(disabled);
  expect(advertise(ether, features()).features.calendar).toBeUndefined();
  expect(advertise(other, features(available)).features.calendar).toBeUndefined();
});
