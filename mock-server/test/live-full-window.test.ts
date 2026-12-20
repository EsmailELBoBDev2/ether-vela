// A broadcast older than its rewind window (VELA_MOCK_LIVE_AGE_MINUTES past
// VELA_MOCK_TIMESHIFT_MINUTES): the window is full and slides, as on a channel Ether has
// run for hours. A fresh tune must still open at the live edge, with the plan, playlist
// headers and segment times Ether publishes (frontend.LiveAnchor: the first segment).
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type * as V from '@vela/protocol/types';
import { launchMock, type RunningMock } from './launch';
import { mediaRoot } from '../media';

// Starting playback needs the generated HLS fixture (mock-server/scripts/make-media.ts); CI has none.
const mediaGenerated = existsSync(join(mediaRoot, 'master.m3u8'));

const device: V.Device = { id: 'full-window-device', name: 'Test', platform: 'web', appVersion: '0.1.0' };
const client = { device, protocolVersions: [0], containers: ['mp4'], videoCodecs: ['h264'], audioCodecs: ['aac'], subtitleFormats: ['webvtt'], hls: true, mse: true };
let mock: RunningMock;
let tokens: V.Tokens;

const call = (path: string, init: RequestInit = {}) => fetch(`${mock.url}/vela/v0${path}`, {
  ...init, headers: { 'Content-Type': 'application/json', ...(tokens ? { Authorization: `Bearer ${tokens.accessToken}`, 'X-Vela-Device-Id': device.id } : {}), ...init.headers } });
const post = (path: string, body: object) => call(path, { method: 'POST', body: JSON.stringify(body) });

beforeAll(async () => {
  mock = await launchMock({ VELA_MOCK_LIVE_AGE_MINUTES: '66' });
  tokens = await (await post('/auth/sign-in', { username: 'demo', password: 'vela', device, idempotencyKey: 'full-window-sign-in' })).json() as V.Tokens;
});
afterAll(async () => { await mock?.stop(); });

test.skipIf(!mediaGenerated)('a fresh tune on a full, sliding window opens at the edge, anchored on the first segment', async () => {
  const channels = await (await call('/live/channels?limit=1')).json() as V.Page<V.Channel>;
  const plan = await (await post('/playback', { channelId: channels.items[0]!.id, client, idempotencyKey: 'full-window-tune' })).json() as V.PlaybackPlan;
  const live = plan.live!;
  const windowStart = live.windowStartSeconds!;
  expect(windowStart).toBeGreaterThan(0);
  expect(live.liveEdgeSeconds! - live.windowStartSeconds!).toBeLessThanOrEqual(60 * 60);
  // Ether starts an unobserved viewer at the edge: no full window of behind-live.
  expect(Math.abs(plan.positionSeconds - live.liveEdgeSeconds!)).toBeLessThan(8);
  expect(live.behindLiveSeconds ?? 0).toBeLessThan(8);
  // Ether sends timelineOriginSeconds on every HLS path (the broadcast encoder's
  // base, 0), on a fresh tune as after Go live and seeks.
  expect(plan.paths[0]!.timelineOriginSeconds).toBe(0);

  const variant = new URL('v360/index.m3u8', new URL(plan.paths[0]!.url ?? '', mock.url));
  const response = await fetch(variant);
  const playlist = await response.text();
  const first = Number(/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(playlist)![1]);
  expect(first).toBeGreaterThan(0);
  expect(playlist).toContain('#EXT-X-START:TIME-OFFSET=-');
  // The plan anchor, the playlist headers and the window start are one anchor: the first segment.
  expect(live.anchor).toEqual({ mediaSequence: first, windowStartSeconds: windowStart });
  expect(response.headers.get('X-Ether-Live-Media-Sequence')).toBe(String(first));
  expect(Number(response.headers.get('X-Ether-Live-Window-Start'))).toBe(windowStart);
  expect(windowStart).toBe(first * 4);
});
