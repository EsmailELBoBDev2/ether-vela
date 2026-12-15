// Live TV recording in the mock (features.liveRecording): the capability, one-off and series
// recording, the window read, the idempotent deletes and the refusals.
import { afterAll, beforeAll, expect, test } from 'bun:test';
import type * as V from '@vela/protocol/types';
import { launchMock, type RunningMock } from './launch';

const device: V.Device = { id: 'recording-device', name: 'Test', platform: 'web', appVersion: '0.1.0' };
const HOUR = 3600_000, DAY = 24 * HOUR;
let mock: RunningMock;
let tokens: V.Tokens | undefined;
let keys = 0;
const key = () => `recording-${++keys}`;

const call = (path: string, init: RequestInit = {}) => fetch(`${mock.url}/vela/v0${path}`, {
  ...init, headers: { 'Content-Type': 'application/json', ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}`, 'X-Vela-Device-Id': device.id } : {}), ...init.headers } });
const send = (method: string, path: string, body?: object) => call(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const get = async <T>(path: string) => (await call(path)).json() as Promise<T>;
const window = (from: number, until: number) => `from=${new Date(from).toISOString()}&until=${new Date(until).toISOString()}`;
const list = (from = Date.now() - HOUR, until = Date.now() + 7 * DAY - 2 * HOUR) => get<V.LiveRecordingsResponse>(`/live/recordings?${window(from, until)}`);

beforeAll(async () => {
  mock = await launchMock({ VELA_MOCK_CHANNELS: '8', VELA_MOCK_LIVE_RECORDING: 'legacy' });
  tokens = await (await send('POST', '/auth/sign-in', { username: 'demo', password: 'vela', device, idempotencyKey: key() })).json() as V.Tokens;
});
afterAll(async () => { await mock?.stop(); });

/** Upcoming programmes on a channel over the next six hours. */
async function upcoming(channelId: string) {
  const now = Date.now();
  const guide = await get<V.GuideResponse>(`/live/guide?${window(now, now + 6 * HOUR)}&channelIds=${channelId}&limit=100`);
  return guide.items.filter(p => Date.parse(p.start) > now);
}

test('the capability offers recording with series rules', async () => {
  expect((await get<V.ServerCapabilities>('/capabilities')).features.liveRecording).toEqual({ available: true, series: true });
});

test('a one-off recording is listed in its window and cancelled with an idempotency key', async () => {
  const programme = (await upcoming('channel-1'))[0]!;
  const request = { programmeId: programme.id, series: false, idempotencyKey: key() };
  const answer = await (await send('POST', '/live/recordings', request)).json() as V.LiveRecordResult;
  expect(answer.recording).toMatchObject({ programmeId: programme.id, channelId: 'channel-1', name: programme.name, start: programme.start, end: programme.end, status: 'scheduled' });
  expect(answer.recording!.ruleId).toBeUndefined();
  // The same key replays the same answer.
  expect(await (await send('POST', '/live/recordings', request)).json()).toEqual(answer);
  const listed = await list();
  expect(listed.items.map(item => item.id)).toContain(answer.recording!.id);
  // A window that ends before the airing leaves it out.
  expect((await list(Date.now() - 2 * HOUR, Date.parse(programme.start))).items.map(item => item.id)).not.toContain(answer.recording!.id);

  // A delete without a body is refused, as every Vela mutation; with a key it is accepted.
  expect((await send('DELETE', `/live/recordings/${answer.recording!.id}`)).status).toBe(400);
  const path = `/live/recordings/${answer.recording!.id}`;
  const deletion = { idempotencyKey: key() };
  const cancelled = await send('DELETE', path, deletion);
  expect(cancelled.status).toBe(200);
  expect(await cancelled.json()).toEqual({ accepted: true });
  const replay = await send('DELETE', path, deletion);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual({ accepted: true });
  expect((await send('DELETE', path, { idempotencyKey: key() })).status).toBe(404);
  expect((await list()).items.map(item => item.id)).not.toContain(answer.recording!.id);
});

test('a series rule records every airing of the programme on its channel and is reused', async () => {
  const programme = (await upcoming('channel-2'))[0]!;
  const first = await (await send('POST', '/live/recordings', { programmeId: programme.id, series: true, idempotencyKey: key() })).json() as V.LiveRecordResult;
  expect(first.rule).toMatchObject({ name: programme.name, channelId: 'channel-2' });
  const again = await (await send('POST', '/live/recordings', { programmeId: programme.id, series: true, idempotencyKey: key() })).json() as V.LiveRecordResult;
  expect(again.rule?.id).toBe(first.rule!.id);
  const listed = await list();
  expect(listed.rules).toEqual([first.rule!]);
  const airings = listed.items.filter(item => item.ruleId === first.rule!.id);
  expect(airings.length).toBeGreaterThan(1);
  expect(airings.every(item => item.name === programme.name && item.channelId === 'channel-2')).toBe(true);
  expect(airings.map(item => item.programmeId)).toContain(programme.id);

  const removed = await send('DELETE', `/live/recording-rules/${first.rule!.id}`, { idempotencyKey: key() });
  expect(await removed.json()).toEqual({ accepted: true });
  const after = await list();
  expect(after.rules).toEqual([]);
  expect(after.items.filter(item => item.ruleId === first.rule!.id)).toEqual([]);
});

test('unknown ids, bad windows and ended programmes are refused', async () => {
  const errorOf = async (response: Response) => ({ status: response.status, code: ((await response.json()) as V.ErrorResponse).error.code });
  expect(await errorOf(await send('POST', '/live/recordings', { programmeId: 'channel-1:1', idempotencyKey: key() }))).toEqual({ status: 404, code: 'not_found' });
  expect(await errorOf(await send('DELETE', '/live/recordings/rec-missing', { idempotencyKey: key() }))).toEqual({ status: 404, code: 'not_found' });
  expect(await errorOf(await send('DELETE', '/live/recording-rules/rule-missing', { idempotencyKey: key() }))).toEqual({ status: 404, code: 'not_found' });
  expect((await call(`/live/recordings?${window(Date.now(), Date.now() + 8 * DAY)}`)).status).toBe(400);
  const now = Date.now();
  const guide = await get<V.GuideResponse>(`/live/guide?${window(now - 4 * HOUR, now)}&channelIds=channel-1&limit=100`);
  const ended = guide.items.find(p => Date.parse(p.end) <= now)!;
  expect(await errorOf(await send('POST', '/live/recordings', { programmeId: ended.id, idempotencyKey: key() })))
    .toEqual({ status: 400, code: 'recording_refused' });
});

test('a server without a DVR says why and refuses the routes', async () => {
  const off = await launchMock({ VELA_MOCK_LIVE_RECORDING: 'off' });
  try {
    const signIn = await fetch(`${off.url}/vela/v0/auth/sign-in`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'demo', password: 'vela', device, idempotencyKey: 'off-sign-in' }) });
    const { accessToken } = await signIn.json() as V.Tokens;
    const headers = { Authorization: `Bearer ${accessToken}`, 'X-Vela-Device-Id': device.id };
    const capabilities = await (await fetch(`${off.url}/vela/v0/capabilities`, { headers })).json() as V.ServerCapabilities;
    expect(capabilities.features.liveRecording).toEqual({ available: false, reason: 'dvr_off', series: false });
    expect((await fetch(`${off.url}/vela/v0/live/recordings?${window(Date.now(), Date.now() + HOUR)}`, { headers })).status).toBe(403);
  } finally {
    await off.stop();
  }
});

test('v2 plans the selected airing, replays creates and accepts bodyless repeat deletes', async () => {
  const v2 = await launchMock({ VELA_MOCK_LIVE_RECORDING: 'v2' });
  try {
    const api = async (path: string, method = 'GET', body?: object, headers?: Record<string, string>) =>
      fetch(`${v2.url}/vela/v0${path}`, {
        method, body: body ? JSON.stringify(body) : undefined,
        headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      });
    const grant = await (await api('/auth/sign-in', 'POST', { username: 'demo', password: 'vela', device, idempotencyKey: key() })).json() as V.Tokens;
    const auth = { Authorization: `Bearer ${grant.accessToken}`, 'X-Vela-Device-Id': device.id };
    const features = await (await api('/capabilities', 'GET', undefined, auth)).json() as V.ServerCapabilities;
    expect(features.features.liveRecording).toEqual({ available: true, series: true, version: 2, rules: true, bodylessDelete: true });
    const now = Date.now();
    const guide = await (await api(`/live/guide?${window(now - 4 * HOUR, now + 5 * HOUR)}&channelIds=channel-1`, 'GET', undefined, auth)).json() as V.GuideResponse;
    const selected = guide.items.find(item => Date.parse(item.start) > now)!;
    expect(selected.seriesEligible).toBe(true);
    const request = { programmeId: selected.id, idempotencyKey: key() };
    const create = () => api('/live/recording-rules', 'POST', request, auth);
    const created = await create();
    expect(created.status).toBe(200);
    const answer = await created.json() as V.LiveRecordRuleResult;
    expect(answer.recording).toMatchObject({ programmeId: selected.id, ruleId: answer.rule.id, status: 'scheduled' });
    expect(await (await create()).json()).toEqual(answer);
    const scheduled = await api(`/live/recordings?${window(now, now + 6 * HOUR)}`, 'GET', undefined, auth);
    expect(scheduled.headers.get('Cache-Control')).toBe('private, no-store');
    expect((await scheduled.json() as V.LiveRecordingsResponse).items).toContainEqual(answer.recording!);
    const remove = (path: string, idempotencyKey = key()) => api(path, 'DELETE', undefined, { ...auth, 'Idempotency-Key': idempotencyKey });
    const jobPath = `/live/recordings/${answer.recording!.id}`;
    const rulePath = `/live/recording-rules/${answer.rule.id}`;
    const deletion = key();
    for (const attempt of [deletion, deletion, key()]) {
      const response = await remove(jobPath, attempt);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ accepted: true });
    }
    expect((await remove(rulePath)).status).toBe(200);
    expect((await remove(rulePath)).status).toBe(200);
    expect((await remove('/live/recordings/unknown')).status).toBe(404);
    const ended = guide.items.find(item => Date.parse(item.end) < now)!;
    const refused = await api('/live/recording-rules', 'POST', { programmeId: ended.id, idempotencyKey: key() }, auth);
    expect(refused.status).toBe(400);
    expect((await refused.json() as V.ErrorResponse).error.code).toBe('programme_ended');
    // The fixture schedule has gaps, so the programme on air now can be on any channel.
    const onAir = await (await api(`/live/guide?${window(now - 4 * HOUR, now + 5 * HOUR)}`, 'GET', undefined, auth)).json() as V.GuideResponse;
    const airing = onAir.items.find(item => item.seriesEligible && Date.parse(item.start) <= now && Date.parse(item.end) > now)!;
    expect(airing).toBeDefined();
    const oneOff = await api('/live/recordings', 'POST', { programmeId: airing.id, idempotencyKey: key() }, auth);
    const job = (await oneOff.json() as V.LiveRecordResult).recording!;
    expect(job.status).toBe('recording');
    expect((await remove(`/live/recordings/${job.id}`)).status).toBe(200);
    const omitted = await api('/live/recording-rules', 'POST', { programmeId: airing.id, idempotencyKey: key() }, auth);
    expect(omitted.status).toBe(200);
    const omittedAnswer = await omitted.json() as V.LiveRecordRuleResult;
    expect(omittedAnswer.outcome).toBe('already_recorded');
    expect(omittedAnswer.recording).toBeUndefined();
  } finally {
    await v2.stop();
  }
});
