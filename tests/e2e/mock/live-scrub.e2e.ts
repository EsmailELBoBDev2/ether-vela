import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

describe('Live scrubbing', () => {
  test('the video presents both drag targets before the pointer is released', async ({ app, browser, screen }) => {
    const title = 'title-1-1';
    await signInMockViewer(app, screen);
    const page = runningBrowserPage(new URL(await browser.url()).origin);
    const watchURL = new URL('/__admin/download-watch/' + title, page.url()).href;
    const before = await page.request.get(watchURL);
    expect(before.status()).toBe(200);
    const saved = await before.json();

    try {
      await app.open('/vela/watch/' + title + '?positionSeconds=0');
      await waitForVideoPlayback(browser, screen);
      await expect(screen.getByTestId('vela-launch')).toBeHidden();
      await screen.getByTestId('player-toggle').press('Enter');
      await expect(screen.getByTestId('player-toggle')).toHaveAttribute('aria-label', 'Play');

      const slider = page.getByTestId('player-scrub');
      const duration = Number(await slider.getAttribute('aria-valuemax'));
      expect(duration).toBeGreaterThan(60);
      const bounds = await slider.boundingBox();
      expect(bounds).not.toBeNull();
      const { x, y, width, height } = bounds!;
      const moveTo = (fraction: number) => page.mouse.move(x + width * fraction, y + height / 2);
      const dragToFrame = async (fraction: number) => {
        // Register before moving. A paused video may present only one frame after a seek.
        await page.evaluate(target => {
          const video = [...document.querySelectorAll('[data-testid="watch-stage"] *')]
            .map(element => element.shadowRoot?.querySelector('video')).find(Boolean);
          if (!video) throw new Error('Watch video missing');
          document.body.removeAttribute('data-scrub-frame');
          const observe: VideoFrameRequestCallback = (_now, frame) => {
            if (Math.abs(frame.mediaTime - target) < 2) {
              document.body.setAttribute('data-scrub-frame', 'landed');
            } else {
              video.requestVideoFrameCallback(observe);
            }
          };
          video.requestVideoFrameCallback(observe);
        }, fraction * duration);
        await moveTo(fraction);
        await expect.poll(() => page.locator('body').getAttribute('data-scrub-frame')).toBe('landed');
      };

      await moveTo(0.05);
      await page.mouse.down();
      try {
        await dragToFrame(0.35);
        await new Promise(resolve => setTimeout(resolve, 250));
        await dragToFrame(0.65);
      } finally {
        await page.mouse.up();
      }
    } finally {
      await app.open('/vela/');
      const restored = await page.request.put(watchURL, { data: saved });
      expect(restored.status()).toBe(200);
    }
  });
});
