import { test, type Browser } from '@e2e-dev/web';
import { expect, type App, type Screen } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoReady } from './player-ready';
import { signInMockViewer } from './sign-in';

async function checkCaptions(app: App, browser: Browser, screen: Screen, route: 'mse' | 'webcodecs') {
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
  if (route === 'mse') {
    // Force the segmented route even when the host can run the packet renderer.
    await page.addInitScript(() => Object.defineProperty(window, 'VideoDecoder', { configurable: true, value: undefined }));
  } else {
    await page.addInitScript(() => {
      const decode = VideoDecoder.prototype.decode;
      VideoDecoder.prototype.decode = function (chunk) {
        decode.call(this, chunk);
        document.documentElement.dataset.velaCaptionWebCodecs = 'decoded';
      };
    });
  }
  try {
    await write(sidecar, { enabled: true, selected: false, pathId: 'transcode', windowed: false, inband: true });
    await app.open('/vela/watch/title-1-1?positionSeconds=1');
    const video = page.getByTestId('watch-stage').locator('video');
    if (route === 'mse') {
      await waitForVideoReady(browser, screen);
      expect(await video.evaluate((element: HTMLVideoElement) => element.currentSrc.startsWith('blob:'))).toBe(true);
      expect(await video.evaluate((element: HTMLVideoElement) => element.videoWidth)).toBe(416);
    } else {
      await expect.poll(() => browser.evaluate(() => document.documentElement.dataset.velaCaptionWebCodecs),
        { timeout: 20_000 }).toBe('decoded');
      await expect(screen.getByTestId('player-scrub')).toBeEnabled();
      expect(await video.evaluate((element: HTMLVideoElement) => element.currentSrc)).toBe('');
    }
    expect([...captionResources].sort()).toEqual(['index.m3u8:200', 'init.mp4:200', 'master.m3u8:200', 'part-0.m4s:200']);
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
    await app.screenshot(`chromium-${route}-caption-menu`);
    await button.press('Enter');
    if (route === 'mse') {
      await video.evaluate((element: HTMLVideoElement) => { element.currentTime = 1.94; });
    } else {
      // The source clears each caption about five frames after it appears. Pause through the
      // shared player control at the first visible cue so polling does not miss that window.
      await cue.evaluate(element => {
        const observer = new MutationObserver(() => {
          if (element.hasAttribute('hidden') || element.textContent !== '♪MUSIC♪') return;
          const pause = document.querySelector<HTMLElement>('[data-testid="player-toggle"][aria-label="Pause"]');
          if (!pause) return;
          observer.disconnect();
          pause.click();
        });
        observer.observe(element, { attributes: true, childList: true, subtree: true });
      });
      await toggle.press('Enter');
      await expect(toggle).toHaveAttribute('aria-label', 'Play');
    }
    await expect.poll(() => cue.textContent()).toBe('♪MUSIC♪');
    await expect.poll(() => cue.isVisible()).toBe(true);
    await app.screenshot(`chromium-${route}-caption-cue`);
    await button.press('Enter');
    await off.press('Enter');
    await expect(off).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => cue.count()).toBe(0);
  } finally {
    await app.open('/vela/');
    await write(sidecar, savedSidecar);
    await write(watch, savedWatch, 'PUT');
  }
}

test('MSE extracts a real HLS caption and the shared menu toggles its cue', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  test.skip(!await browser.evaluate(() => /Chrome\//.test(navigator.userAgent)), 'Exercises the Chromium MSE route');
  await checkCaptions(app, browser, screen, 'mse');
});

test('WebCodecs extracts the same real HLS caption through the packet route', async ({ app, browser, screen }) => {
  test.skip(!process.env.VELA_E2E_WEBGPU_CDP, 'Requires a WebGPU Chrome CDP session and the player asset payload');
  await signInMockViewer(app, screen);
  test.skip(!await browser.evaluate(() => /Chrome\//.test(navigator.userAgent)), 'Exercises the Chromium packet route');
  await checkCaptions(app, browser, screen, 'webcodecs');
});
