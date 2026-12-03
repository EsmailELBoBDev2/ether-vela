import { expect, test } from 'bun:test';
import { calendarToday, DAY } from '../../packages/core/src/calendar';
import type { CalendarResponse, ServerCapabilities, Tokens } from '../../packages/protocol/types';
import { launchMock } from './launch';

test('Calendar validates queries and revalidates private viewer results', async () => {
  const mock = await launchMock({});
  try {
    const device = { id: 'calendar-test-device', name: 'Calendar test', platform: 'web', appVersion: '0.2.90' };
    const post = (path: string, data: object) => fetch(mock.url + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    const session = await post('/vela/v0/auth/sign-in', { username: 'demo', password: 'vela', device, idempotencyKey: 'calendar-test' });
    expect(session.status).toBe(200);
    const { accessToken } = await session.json() as Tokens;
    const headers = { Authorization: `Bearer ${accessToken}`, 'X-Vela-Device-Id': device.id };
    const timezone = 'America/Toronto';
    const now = Date.now();
    const start = calendarToday(now - 10 * DAY, timezone);
    const end = calendarToday(now + 24 * DAY, timezone);
    const query = new URLSearchParams({ start, end, timezone });
    const url = `${mock.url}/vela/v0/calendar?${query}`;
    const read = (changes?: Record<string, string>) => fetch(`${mock.url}/vela/v0/calendar?${new URLSearchParams({ ...Object.fromEntries(query), ...changes })}`, { headers });
    const getOffer = async () => (await (await fetch(`${mock.url}/vela/v0/capabilities`, { headers })).json() as ServerCapabilities).features.calendar;
    expect(await getOffer()).toEqual({ available: true });
    expect((await fetch(url)).status).toBe(401);
    const all = await read();
    expect(all.status).toBe(200);
    expect(all.headers.get('cache-control')).toEqual('private, max-age=0, must-revalidate');
    expect((await fetch(url, { headers: { ...headers, 'If-None-Match': all.headers.get('etag')! } })).status).toBe(304);
    const { events } = await all.json() as CalendarResponse;
    expect(events.some(event => event.watched && event.available)).toBe(true);
    expect(events.some(event => !event.available && event.badges?.includes('finale'))).toBe(true);
    for (const event of events) {
      expect(event.date >= start && event.date <= end).toBe(true);
      if (event.airAt) expect(event.date).toBe(calendarToday(Date.parse(event.airAt), timezone));
    }
    const mine = await (await read({ filter: 'mine' })).json() as CalendarResponse;
    const picks = await (await read({ filter: 'picks' })).json() as CalendarResponse;
    expect(mine.events).toEqual(events.filter(event => event.reason !== 'pick'));
    expect(picks.events).toEqual(events.filter(event => event.reason === 'pick'));
    expect(mine.events.length).toBeGreaterThan(0);
    expect(picks.events.length).toBeGreaterThan(0);
    const invalidQueries: Record<string, string>[] = [{ timezone: 'Fake/Timezone' }, { filter: 'popular' }, { start: '2026-02-30' }, { end: calendarToday(now + 42 * DAY, timezone) }];
    for (const invalid of invalidQueries) {
      expect((await read(invalid)).status).toBe(400);
    }
    await post('/__admin/calendar', { calendarEmptyPicks: true });
    expect(await (await read({ filter: 'picks' })).json()).toEqual({ events: [] });
    expect(await (await read()).json()).toEqual(mine);
    await post('/__admin/calendar', { calendarDisabled: true });
    expect(await getOffer()).toEqual({ available: false, reason: 'disabled_by_owner' });
    expect((await read()).status).toBe(404);
  } finally {
    await mock.stop();
  }
});

test('an older mock has no Calendar capability', async () => {
  const mock = await launchMock({ VELA_MOCK_CALENDAR: 'absent' });
  try {
    const capabilities = await (await fetch(`${mock.url}/vela/v0/capabilities`)).json() as ServerCapabilities;
    expect(capabilities.features).not.toHaveProperty('calendar');
  } finally {
    await mock.stop();
  }
});
