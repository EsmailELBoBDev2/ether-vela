import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoReady } from './player-ready';
import { signInMockViewer } from './sign-in';

test('MSE extracts a real HLS caption and the shared menu toggles its cue', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  test.skip(!await browser.evaluate(() => /Chrome\//.test(navigator.userAgent)),
    'Exercises the Chromium MSE route');
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  const captionResources = new Set<string>();
  page.on('response', response => {
    const name = /\/cea\/(master\.m3u8|index\.m3u8|init\.mp4|part-0\.m4s)$/.exec(new URL(response.url()).pathname)?.[1];
    if (name) captionResources.add(`${name}:${response.status()}`);
  });
  const sidecar = origin + '/__admin/sidecar';
  const watch = origin + '/__admin/download-watch/title-1-1';
  const savedSidecar = await (await fetch(sidecar)).json();
  const savedWatch = await (await fetch(watch)).json();
  const write = async (url: string, value: unknown, method = 'POST') => {
    const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
    expect(response.status).toBe(200);
  };
  // Force the segmented route on Chromium even when the test machine can run the packet renderer.
  await page.addInitScript(() => Object.defineProperty(window, 'VideoDecoder', { configurable: true, value: undefined }));
  try {
    await write(sidecar, { enabled: true, selected: false, pathId: 'transcode', windowed: false, inband: true });
    await app.open('/vela/watch/title-1-1?positionSeconds=1');
    await waitForVideoReady(browser, screen);
    const video = page.getByTestId('watch-stage').locator('video');
    expect(await video.evaluate((element: HTMLVideoElement) => element.currentSrc.startsWith('blob:'))).toBe(true);
    expect([...captionResources].sort()).toEqual(['index.m3u8:200', 'init.mp4:200', 'master.m3u8:200', 'part-0.m4s:200']);
    expect(await video.evaluate((element: HTMLVideoElement) => element.videoWidth)).toBe(416);
    const button = screen.getByTestId('player-cc-button');
    const off = screen.getByTestId('player-cc-off');
    const caption = screen.getByRole('radio', 'English, CEA-608', { exact: true });
    const cue = page.locator('[data-vela-in-stream-captions]');
    const toggle = screen.getByTestId('player-toggle');
    if (await toggle.getAttribute('aria-label') === 'Pause') await toggle.press('Enter');
    await button.press('Enter');
    await expect(off).toHaveAttribute('aria-checked', 'true');
    await expect(screen.getByRole('radio', 'sidecar, English · WebVTT', { exact: true })).toBeVisible();
    await expect.poll(() => cue.count()).toBe(0);
    await caption.press('Enter');
    await expect(caption).toHaveAttribute('aria-checked', 'true');
    await app.screenshot('chromium-hls-caption-menu');
    await button.press('Enter');
    await video.evaluate((element: HTMLVideoElement) => {
      element.currentTime = 1.94;
    });
    await expect.poll(() => cue.textContent()).toBe('♪MUSIC♪');
    await expect.poll(() => cue.isVisible()).toBe(true);
    await app.screenshot('chromium-hls-caption-cue');
    await button.press('Enter');
    await off.press('Enter');
    await expect(off).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => cue.count()).toBe(0);
  } finally {
    await app.open('/vela/');
    await write(sidecar, savedSidecar);
    await write(watch, savedWatch, 'PUT');
  }
});
