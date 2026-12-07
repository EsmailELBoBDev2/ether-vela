import { calendarRangeValid, calendarToday, dayKey, DAY, parseDay } from '../packages/core/src/calendar';
import { allTitles, artwork, episodes, titles } from '@vela/protocol/fixtures/catalogue';
import type { CalendarEvent, CalendarFilter, CalendarResponse, Feature, Title } from '@vela/protocol/types';

export const calendarFlags = {
  calendarDisabled: process.env.VELA_MOCK_CALENDAR === '0',
  calendarEmptyPicks: process.env.VELA_MOCK_CALENDAR_EMPTY_PICKS === '1',
};

export function calendarFeature(): Feature | undefined {
  if (process.env.VELA_MOCK_CALENDAR === 'absent' || process.env.VELA_MOCK_OLD === '1') return undefined;
  return calendarFlags.calendarDisabled ? { available: false, reason: 'disabled_by_owner' } : { available: true };
}

const meridian = titles.find(title => title.id === 'show-meridian')!;
const fixtureTime = Date.now();
const date = parseDay(calendarToday(fixtureTime, 'UTC'));

function series(id: string, name: string, names: string[]) {
  const show: Title = { ...meridian, id, name, rating: 'PG', artwork: [artwork(id), artwork(id, 'backdrop')] };
  const season: Title = { ...show, id: `${id}-s1`, kind: 'season', name: 'Season 1', showId: id, showName: name, seasonNumber: 1 };
  const entries = names.map((name, index): Title => ({
    ...season, id: `${id}-e${index + 1}`, kind: 'episode', name, episodeNumber: index + 1, durationSeconds: 180,
    artwork: [...show.artwork, artwork(`${id}-e${index + 1}`, 'still')],
  }));
  allTitles.push(show, season, ...entries);
  return { season, entries };
}

const harbor = series('calendar-harbor', 'Harbor Lights', ['A Long Way Home', 'Low Tide', 'The Last Crossing']);
const signal = series('calendar-signal', 'The Signal Room', ['First Contact', 'White Noise']);

interface Fixture {
  offset: number;
  title: Title;
  reason: CalendarEvent['reason'];
  hour?: number;
  badge?: string;
  watched?: boolean;
}

const fixture: Fixture[] = [
  { offset: -12, title: episodes[0]!, reason: 'watching', hour: 23, watched: true },
  { offset: -4, title: harbor.entries[0]!, reason: 'following', hour: 22, badge: 'premiere', watched: true },
  // An upcoming episode can have only the series poster, as in Ether's Calendar.
  { offset: 0, title: { ...episodes[2]!, artwork: [artwork(meridian.id)] }, reason: 'watching', badge: 'new' },
  { offset: 0, title: titles[3]!, reason: 'pick' },
  { offset: 1, title: titles[0]!, reason: 'watchlist' },
  { offset: 2, title: signal.season, reason: 'pick', hour: 23, badge: 'premiere' },
  { offset: 2, title: harbor.entries[1]!, reason: 'following', hour: 20 },
  { offset: 5, title: episodes[3]!, reason: 'watching', hour: 1 },
  { offset: 6, title: titles[30]!, reason: 'pick' },
  { offset: 9, title: harbor.entries[2]!, reason: 'following', hour: 21, badge: 'finale' },
  { offset: 12, title: episodes[4]!, reason: 'watching', hour: 1 },
  { offset: 14, title: titles[15]!, reason: 'watchlist', badge: 'new' },
  { offset: 18, title: titles[46]!, reason: 'pick' },
  { offset: 19, title: episodes[5]!, reason: 'watching', hour: 1, badge: 'finale' },
  { offset: 23, title: titles[17]!, reason: 'pick' },
];

export function calendarResponse(query: URLSearchParams, viewer: string, present: (title: Title) => Title): CalendarResponse | undefined {
  const start = query.get('start') ?? '';
  const end = query.get('end') ?? '';
  const timezone = query.get('timezone') ?? '';
  const filter = query.get('filter') ?? 'all';
  if (!calendarRangeValid(start, end) || !['all', 'mine', 'picks'].includes(filter)) return undefined;
  if (!timezone || /^[+-]/.test(timezone)) return undefined;
  try { calendarToday(Date.now(), timezone); } catch { return undefined; }

  const localToday = parseDay(calendarToday(fixtureTime, timezone));
  const events = fixture.flatMap((item): CalendarEvent[] => {
    if (viewer !== 'viewer-demo' || !included(filter as CalendarFilter, item.reason)) return [];
    const instant = date + item.offset * DAY + (item.hour ?? 0) * 3_600_000;
    const local = item.hour === undefined ? dayKey(localToday + item.offset * DAY) : calendarToday(instant, timezone);
    if (local < start || local > end) return [];
    const title = present(item.title);
    const episode = title.kind === 'episode' || title.kind === 'season';
    return [{
      id: `release:${title.id}`, date: local,
      ...(item.hour === undefined ? {} : { airAt: new Date(instant).toISOString() }),
      title, kind: episode ? 'episode' : 'movie',
      ...(episode ? {
        show: { id: title.showId!, name: title.showName! }, season: title.seasonNumber,
        ...(title.kind === 'episode' ? { episode: title.episodeNumber, episodeName: title.name } : {}),
      } : {}),
      reason: item.reason, watched: item.watched === true,
      available: instant <= Date.now(), ...(item.badge ? { badges: [item.badge] } : {}),
    }];
  });
  events.sort((a, b) => a.date.localeCompare(b.date) || (a.airAt ?? '').localeCompare(b.airAt ?? '') || a.title.name.localeCompare(b.title.name));
  return { events };
}

function included(filter: CalendarFilter, reason: CalendarEvent['reason']): boolean {
  if (reason === 'pick') return !calendarFlags.calendarEmptyPicks && filter !== 'mine';
  return filter !== 'picks';
}
