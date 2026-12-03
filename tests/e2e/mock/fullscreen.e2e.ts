import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { videoState, waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

test('fullscreen keeps the same video playing through Escape and re-entry', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const path = '/__admin/download-watch/title-1-1';
  const saved = await browser.evaluate(async path => (await (await fetch(path)).json()), path);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const button = page.getByRole('button', { name: /^(Fullscreen|Exit full screen)$/ });
  const fullscreen = () => browser.evaluate(() => document.fullscreenElement === document.documentElement);
  try {
    await app.open('/vela/watch/title-1-1?positionSeconds=0');
    await waitForVideoPlayback(browser, screen);
    const player = await page.evaluateHandle(() => {
      const stage = document.querySelector('[data-testid="watch-stage"]');
      for (const element of stage?.querySelectorAll('*') ?? []) {
        const video = element.shadowRoot?.querySelector('video');
        if (video) {
          const playback = { video, source: video.currentSrc, emptied: false };
          video.addEventListener('emptied', () => { playback.emptied = true; }, { once: true });
          return playback;
        }
      }
      throw new Error('Expected a playing video in the watch stage');
    });
    const sameVideo = () => player.evaluate(({ video, source, emptied }) =>
      video.isConnected && video.currentSrc === source && !emptied);
    const verifyPlaying = async (since: number) => {
      await expect.poll(async () => {
        const video = await videoState(browser);
        return video.hasFrame && !video.paused && !video.seeking && video.position > since;
      }).toBe(true);
      expect(await sameVideo()).toBe(true);
    };

    await browser.mouse.move(720, 700);
    const beforeEnter = (await videoState(browser)).position;
    await button.click();
    await expect.poll(fullscreen).toBe(true);
    await verifyPlaying(beforeEnter);
    await app.screenshot('fullscreen-entered-playing');

    const beforeEscape = (await videoState(browser)).position;
    await page.keyboard.press('Escape');
    await expect.poll(fullscreen).toBe(false);
    await verifyPlaying(beforeEscape);
    await app.screenshot('fullscreen-escaped-playing');

    await browser.mouse.move(721, 700);
    const beforeReentry = (await videoState(browser)).position;
    await button.click();
    await expect.poll(fullscreen).toBe(true);
    await verifyPlaying(beforeReentry);
    await app.screenshot('fullscreen-reentered-playing');
    await expect(screen.getByRole('button', /^(Fullscreen|Exit full screen)$/)).toHaveAttribute('aria-label', 'Exit full screen');
    await button.click();
    await expect.poll(fullscreen).toBe(false);
    await expect(screen.getByRole('button', /^(Fullscreen|Exit full screen)$/)).toHaveAttribute('aria-label', 'Fullscreen');
    await player.dispose();
  } finally {
    await app.open('/vela/');
    expect(await browser.evaluate(async ({ path, saved }) => (await fetch(path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(saved),
    })).status, { path, saved })).toBe(200);
  }
});
