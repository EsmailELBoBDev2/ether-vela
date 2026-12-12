import { expect, test } from 'bun:test';
import type { ImageSubtitleListing, PlaybackPlan } from '@vela/protocol/types';
import { ImageSubtitleFallback, ImageSubtitleSource, ImageSubtitleUnavailable, imageSubtitleFormat,
  imageSubtitleRetryMs, imageSubtitleTitleMs, imageSubtitleWindow, nextImageSubtitleWindow } from '../src/protocol/image-subtitles';
import { mediaPlan } from '../src/protocol/media';

const origin = 'http://mock';
const url = origin + '/sessions/media/s/g/subtitles/7.pgs?source=rev';
const listing = {
  format: 'pgs', trackId: '7', language: 'en', forced: true, default: false, width: 1920, height: 1080,
  canvasSource: 'subtitle', windowDurationMs: 30_000, durationMs: 65_000, windowCount: 3,
  windowUrlTemplate: url + '&window={window}', extension: 'sup', contentType: 'application/octet-stream',
  timestampOffsetMs: -10_000,
} satisfies ImageSubtitleListing;
const signal = () => new AbortController().signal;

test('indexes title time and prefetches only the immediate neighbour inside a known title', () => {
  expect([-100, 0, 29_999, 30_000, 65_000, 100_000].map(ms => imageSubtitleWindow(listing, ms)))
    .toEqual([0, 0, 0, 1, 2, 2]);
  expect([0, 1, 2].map(window => nextImageSubtitleWindow(listing, window))).toEqual([1, 2, undefined]);
  expect(nextImageSubtitleWindow({ ...listing, windowCount: 0 }, 50)).toBe(51);
});

test('maps source PTS to title time, including unsigned PGS clock wrap', () => {
  expect(imageSubtitleTitleMs(3_600_000, listing.timestampOffsetMs, 30_000)).toBe(30_000);
  expect(imageSubtitleTitleMs(45_000, -47_700_000, 20_000)).toBeCloseTo(22_358.844, 3);
  expect(imageSubtitleFormat('dvdsub')).toBe('vobsub');
});

test('retries a pending window with the server hint, then keeps an empty window as valid data', async () => {
  const reads: string[] = [];
  const waits: number[] = [];
  const source = new ImageSubtitleSource(url, '7', async (href, init) => {
    reads.push(href);
    expect(init.redirect).toBe('error');
    expect(init.credentials).toBe('omit');
    if (reads.length === 1) return Response.json(listing);
    if (reads.length === 2) return Response.json({ status: 'pending' }, { status: 202, headers: { 'Retry-After': '1' } });
    return Response.json({ status: 'empty', window: 1 });
  }, async ms => { waits.push(ms); });
  const manifest = await source.describe(signal());
  const result = await source.window(manifest, 1, signal());
  expect(result.bytes.length).toBe(0);
  expect(await source.window(manifest, 1, signal())).toBe(result);
  expect(reads).toEqual([url, url + '&window=1', url + '&window=1']);
  expect(waits).toEqual([1000]);
  expect(imageSubtitleRetryMs('2', 0)).toBe(2000);
  expect(imageSubtitleRetryMs('90', 1)).toBe(5000);
  expect(imageSubtitleRetryMs('1', 4)).toBeUndefined();
});

test('a bounded pending response does not trigger burn-in, but a matching 502 does once', async () => {
  let attempts = 0;
  const source = new ImageSubtitleSource(url, '7', async () => {
    attempts++;
    return Response.json({ status: 'pending' }, { status: 202 });
  }, async () => {});
  const fallback = new ImageSubtitleFallback();
  const pending = await source.window(listing, 1, signal()).catch(error => error);
  expect(attempts).toBe(5);
  expect(fallback.take('7', true, pending)).toBe(false);
  const failed = new ImageSubtitleSource(url, '7', async () =>
    Response.json({ code: 'subtitle_window_unavailable' }, { status: 502 }));
  const error = await failed.window(listing, 1, signal()).catch(error => error);
  expect(error).toBeInstanceOf(ImageSubtitleUnavailable);
  expect(fallback.take('7', false, error)).toBe(false);
  expect(fallback.take('7', true, error)).toBe(true);
  expect(fallback.take('7', true, error)).toBe(false);
  expect(fallback.take('8', true, error)).toBe(true);
});

test('refuses plans, window URLs and previous links outside the broker or the bound grant', async () => {
  const plan = {
    paths: [], audioTracks: [], subtitleTracks: [
      { id: '7', delivery: { kind: 'external', format: 'dvdsub', url: '/sessions/media/s/g/subtitles/7.vobsub?source=r' } },
    ],
  } as unknown as PlaybackPlan;
  expect(mediaPlan(plan, origin).subtitleTracks[0]?.delivery).toHaveProperty('url',
    origin + '/sessions/media/s/g/subtitles/7.vobsub?source=r');
  for (const path of ['http://other/sessions/media/s/g', '/vela/v0/subtitles', '/sessions/media/s/%2e%2e/%2e%2e/%2e%2e/private']) {
    const track = plan.subtitleTracks[0]!;
    expect(() => mediaPlan({ ...plan, subtitleTracks: [{ ...track,
      delivery: { kind: 'external', format: 'pgs', url: path } }] }, origin)).toThrow();
  }
  const source = new ImageSubtitleSource(url, '7', async () =>
    Response.json({ status: 'empty', window: 1 }, {
      headers: { Link: '<' + url.replace('/s/g/', '/s/wrong/') + '&window=0>; rel=prev' },
    }));
  await expect(source.window(listing, 1, signal())).rejects.toThrow('Invalid previous');
  await expect(source.window({ ...listing, windowUrlTemplate: url.replace('rev', 'other') + '&window={window}' },
    1, signal())).rejects.toThrow('Invalid image subtitle window URL');
});

test('reads a dvdsub listing and preserves the Matroska bytes for a host decoder', async () => {
  const dvdURL = url.replace('.pgs', '.vobsub');
  const mks = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3]);
  const read = new ImageSubtitleSource(dvdURL, '7', async href => href === dvdURL
    ? Response.json({ ...listing, format: 'dvdsub', extension: 'mks', contentType: 'video/x-matroska',
      windowUrlTemplate: dvdURL + '&window={window}' })
    : new Response(mks, { headers: { 'Content-Type': 'video/x-matroska' } }));
  const described = await read.describe(signal());
  expect(described.extension).toBe('mks');
  expect((await read.window(described, 0, signal())).bytes).toEqual(mks);
  expect((await read.window(described, -1, signal())).bytes).toEqual(mks);
  await expect(read.window(described, -2, signal())).rejects.toThrow('outside the title');
  await expect(read.window(described, described.windowCount, signal())).rejects.toThrow('outside the title');
});
