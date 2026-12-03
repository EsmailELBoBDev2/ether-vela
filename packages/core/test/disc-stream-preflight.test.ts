import { expect, test } from 'bun:test';
import { playlistRetryDelay, preflightDiscStream } from '../src/disc/stream-preflight';

const url = 'https://example.test/disc.m3u8';
const playlist = '#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nsegment.m4s\n';

test('playlist backoff honours Retry-After seconds and HTTP dates, with a bounded default', () => {
  const now = Date.UTC(2026, 0, 1);
  expect(playlistRetryDelay('1', 3, now)).toBe(1000);
  expect(playlistRetryDelay(new Date(now + 4000).toUTCString(), 0, now)).toBe(4000);
  expect(playlistRetryDelay(new Date(now - 1000).toUTCString(), 0, now)).toBe(250);
  expect(playlistRetryDelay(null, 0, now)).toBe(1000);
  expect(playlistRetryDelay('invalid', 9, now)).toBe(8000);
});

test('only a media playlist with actual segments completes preparation', async () => {
  const steps = [
    new Response(null, { status: 503, headers: { 'Retry-After': '0' } }),
    new Response(null, { status: 425, headers: { 'Retry-After': '0' } }),
    new Response(null, { status: 429, headers: { 'Retry-After': '0' } }),
    new Response('#EXTM3U\n#EXTINF:1,\n#EXT-X-ENDLIST', { headers: { 'Retry-After': '0' } }),
    new Response(playlist),
  ];
  await preflightDiscStream(url, new AbortController().signal, async () => steps.shift()!);
  expect(steps).toHaveLength(0);
});

test('a terminal HTTP error fails immediately', async () => {
  await expect(preflightDiscStream(url, new AbortController().signal, async () => new Response(null, { status: 404 })))
    .rejects.toThrow('HTTP 404');
});

test('cancellation interrupts a Retry-After wait', async () => {
  const controller = new AbortController();
  let requests = 0;
  const pending = preflightDiscStream(url, controller.signal, async () => {
    requests++;
    return new Response(null, { status: 503, headers: { 'Retry-After': '60' } });
  });
  await Promise.resolve();
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(requests).toBe(1);
});
