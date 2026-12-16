import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

for (const scenario of [
  { name: 'warm admission', delayMs: 100, rejects: 0, timeout: false },
  { name: 'warm refusal', delayMs: 100, rejects: 1, timeout: false },
  { name: 'warm timeout', delayMs: 2000, rejects: 0, timeout: true },
]) test(`MSE requests the target init in order after ${scenario.name}`, async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  test.skip(!await browser.evaluate(() => 'MediaSource' in window || 'ManagedMediaSource' in window),
    'Requires a browser with a Media Source implementation');
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  const faults = origin + '/__admin/faults';
  const watch = origin + '/__admin/download-watch/title-1-2';
  const saved = await (await fetch(faults)).json() as { adaptiveRungFacts: boolean; adaptiveWarmReplyDelayMs: number; adaptiveWarmRejects: number };
  const savedWatch = await (await fetch(watch)).json();
  const write = async (url: string, value: unknown, method = 'POST') => {
    expect((await fetch(url, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
    })).status).toBe(200);
  };
  const segments = new Set<number>();
  const openingSegments: number[] = [];
  const openingHeaders = new Map<number, Record<string, string>>();
  let beforeWarm: number[] | undefined;
  let firstUpper: { sequence: number; lastLower: number } | undefined;
  const warmReplies: { warming: boolean; reason?: string }[] = [];
  let warmAt: number | undefined;
  let replyAt: number | undefined;
  let upperPlaylistAt: number | undefined;
  let upperInitAt: number | undefined;
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    const match = /\/v(360|540|720)\/seg-(\d+)\.m4s$/.exec(path);
    if (match) {
      segments.add(Number(match[1]));
      if (match[1] === '360') openingSegments.push(Number(match[2]));
      else if (!firstUpper) firstUpper = { sequence: Number(match[2]), lastLower: Math.max(...openingSegments) };
    }
    if (beforeWarm === undefined && /\/sessions\/[^/]+\/warm$/.test(path)) {
      beforeWarm = [...openingSegments];
      warmAt = performance.now();
    }
    if (/\/v540\/[^/]+\.m3u8$/.test(path)) upperPlaylistAt ??= performance.now();
    if (/\/v540\/init\.mp4$/.test(path)) upperInitAt ??= performance.now();
  });
  page.on('response', async response => {
    if (/\/sessions\/[^/]+\/warm$/.test(new URL(response.url()).pathname)) {
      replyAt = performance.now();
      const result = await response.json() as { warming: boolean; reason?: string };
      warmReplies.push(result);
    }
    const match = /\/v360\/seg-(\d+)\.m4s$/.exec(new URL(response.url()).pathname);
    if (match) openingHeaders.set(Number(match[1]), response.headers());
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'VideoDecoder', { configurable: true, value: undefined });
    // Force WebKit through the application-owned MSE path for this fixture too.
    const canPlayType = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (type) {
      return type === 'application/vnd.apple.mpegurl' ? '' : canPlayType.call(this, type);
    };
    HTMLVideoElement.prototype.getVideoPlaybackQuality = function () {
      return { totalVideoFrames: Math.floor(this.currentTime * 24), droppedVideoFrames: 0 } as VideoPlaybackQuality;
    };
  });
  try {
    await write(faults, { adaptiveRungFacts: true, adaptiveWarmReplyDelayMs: scenario.delayMs, adaptiveWarmRejects: scenario.rejects });
    const warm = page.waitForResponse(response => /\/sessions\/[^/]+\/warm$/.test(new URL(response.url()).pathname));
    void warm.catch(() => {});
    await app.open('/vela/watch/title-1-2?positionSeconds=0');
    const video = page.getByTestId('watch-stage').locator('video');
    const reply = await warm;
    expect(reply.status()).toBe(202);
    expect(reply.request().postDataJSON()).toEqual({ variant: 1 });
    const expectedReply = scenario.rejects ? { warming: false, reason: 'warm_unavailable' } : { warming: true };
    expect(await reply.json()).toEqual(expectedReply);
    expect(beforeWarm).toEqual([0, 1, 2]);
    expect(openingHeaders.get(0)?.['x-ether-paced']).toBe('1');
    expect(openingHeaders.get(1)?.['accept-ranges']).toBe('none');
    expect(openingHeaders.get(1)?.['content-length']).toBeUndefined();
    expect(openingHeaders.get(1)?.['x-ether-paced']).toBeUndefined();
    expect(openingHeaders.get(2)?.['x-ether-paced']).toBeUndefined();
    expect(openingHeaders.get(2)?.['accept-ranges']).toBe('bytes');
    await expect.poll(() => video.evaluate((value: HTMLVideoElement) => ({
      height: value.videoHeight, position: Math.floor(value.currentTime), state: value.readyState,
    })), { timeout: 30_000 }).toMatchObject({ height: 540 });
    expect(warmReplies).toEqual([expectedReply]);
    expect(warmAt).toBeDefined();
    expect(replyAt).toBeDefined();
    expect(upperPlaylistAt).toBeDefined();
    expect(upperInitAt).toBeDefined();
    expect(upperPlaylistAt!).toBeGreaterThanOrEqual(warmAt!);
    expect(upperInitAt!).toBeGreaterThanOrEqual(upperPlaylistAt!);
    if (scenario.timeout) {
      expect(upperPlaylistAt! - warmAt!).toBeGreaterThanOrEqual(250);
      expect(upperInitAt!).toBeLessThan(replyAt!);
    } else {
      expect(upperPlaylistAt!).toBeGreaterThanOrEqual(replyAt!);
    }
    expect(firstUpper?.sequence).toBe((firstUpper?.lastLower ?? -2) + 1);
    expect([...segments].sort((a, b) => a - b)).toEqual([360, 540]);
  } finally {
    await app.open('/vela/');
    await write(faults, { adaptiveRungFacts: saved.adaptiveRungFacts,
      adaptiveWarmReplyDelayMs: saved.adaptiveWarmReplyDelayMs, adaptiveWarmRejects: saved.adaptiveWarmRejects });
    await write(watch, savedWatch, 'PUT');
  }
});

test('MSE starts on the server rendition when a fixed path lists multiple offers', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  test.skip(!await browser.evaluate(() => 'MediaSource' in window || 'ManagedMediaSource' in window),
    'Requires a browser with a Media Source implementation');
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  const faults = origin + '/__admin/faults';
  const watch = origin + '/__admin/download-watch/title-1-2';
  const saved = await (await fetch(faults)).json() as { serverOwnedRungStart: boolean };
  const savedWatch = await (await fetch(watch)).json();
  const requested: number[] = [];
  page.on('request', request => {
    const height = /\/v(360|540|720)\/seg-\d+\.m4s$/.exec(new URL(request.url()).pathname)?.[1];
    if (height) requested.push(Number(height));
  });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'VideoDecoder', { configurable: true, value: undefined });
    const canPlayType = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (type) {
      return type === 'application/vnd.apple.mpegurl' ? '' : canPlayType.call(this, type);
    };
  });
  const setFault = (serverOwnedRungStart: boolean) => fetch(faults, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ serverOwnedRungStart }),
  });
  try {
    expect((await setFault(true)).status).toBe(200);
    await app.open('/vela/watch/title-1-2?positionSeconds=0');
    const video = page.getByTestId('watch-stage').locator('video');
    await expect.poll(() => video.evaluate((value: HTMLVideoElement) => ({
      height: value.videoHeight, playing: value.currentTime > 0,
    })), { timeout: 30_000 }).toEqual({ height: 720, playing: true });
    expect([...new Set(requested)]).toEqual([720]);
  } finally {
    await app.open('/vela/');
    expect((await setFault(saved.serverOwnedRungStart)).status).toBe(200);
    expect((await fetch(watch, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(savedWatch),
    })).status).toBe(200);
  }
});
