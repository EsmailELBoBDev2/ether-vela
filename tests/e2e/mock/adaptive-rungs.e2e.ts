import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('MSE opens on the sustainable encoder without warming or requesting an unsustainable rendition', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  test.skip(!await browser.evaluate(() => 'MediaSource' in window || 'ManagedMediaSource' in window),
    'Requires a browser with a Media Source implementation');
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  const faults = origin + '/__admin/faults';
  const watch = origin + '/__admin/download-watch/title-1-2';
  const saved = await (await fetch(faults)).json() as { adaptiveRungFacts: boolean };
  const savedWatch = await (await fetch(watch)).json();
  const write = async (url: string, value: unknown, method = 'POST') => {
    expect((await fetch(url, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
    })).status).toBe(200);
  };
  const requests: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    const match = /\/v(360|540|720)\/(?:init\.mp4|seg-\d+\.m4s)$/.exec(path);
    if (match) requests.push(match[1]);
    if (path.endsWith('/warm')) requests.push('warm');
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
    await write(faults, { adaptiveRungFacts: true });
    for (let i = 0; i < 2; i++) {
      requests.length = 0;
      await app.open('/vela/watch/title-1-2?positionSeconds=0');
      const video = page.getByTestId('watch-stage').locator('video');
      await expect.poll(() => video.evaluate((value: HTMLVideoElement) => ({
        height: value.videoHeight, playing: value.currentTime > 1,
      })), { timeout: 30_000 }).toEqual({ height: 360, playing: true });
      // It opens on the sustainable 360p encoder, never warms or asks for the unsustainable 720p
      // (speed 0.8), and may climb to the sustainable 540p once playing (fast first upgrade).
      expect(requests[0]).toBe('360');
      expect(requests).not.toContain('warm');
      expect(requests).not.toContain('720');
      await app.open('/vela/');
    }
  } finally {
    await app.open('/vela/');
    await write(faults, { adaptiveRungFacts: saved.adaptiveRungFacts });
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
