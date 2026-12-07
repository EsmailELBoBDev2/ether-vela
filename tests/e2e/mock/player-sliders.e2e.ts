import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

function fillPercent(slider: ReturnType<ReturnType<typeof runningBrowserPage>['getByTestId']>): Promise<number> {
  return slider.evaluate(track => {
    const fill = track.firstElementChild?.firstElementChild as HTMLElement;
    return Number.parseFloat(fill.style.width);
  });
}

test('the muted video volume slider previews the press and releases its thumb', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const watch = new URL('/__admin/download-watch/title-1-1', page.url()).href;
  const before = await (await page.request.get(watch)).json();
  try {
    await app.open('/vela/watch/title-1-1');
    await waitForVideoPlayback(browser, screen);
    await expect(screen.getByTestId('vela-launch')).toBeHidden();
    const slider = page.getByTestId('player-volume');
    await slider.waitFor();
    const box = (await slider.boundingBox())!;
    await slider.click({ trial: true, position: { x: box.width / 4, y: box.height / 2 } });
    await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2);
    await page.mouse.down();
    try {
      await expect.poll(async () => Math.round(await fillPercent(slider))).toBe(25);
      await app.screenshot('volume-quarter');
    } finally {
      await page.mouse.up();
    }
    // The muted browser reports zero volume. The thumb must stop showing the drag preview.
    await expect.poll(() => fillPercent(slider)).toBe(0);
  } finally {
    await app.open('/vela/');
    expect((await page.request.put(watch, { data: before })).status()).toBe(200);
  }
});

test('a Now Playing tap seeks within the audio track and releases its preview', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const watch = new URL('/__admin/download-watch/track-gapless-sweep-aac-1-01', page.url()).href;
  const before = await (await page.request.get(watch)).json();
  try {
    await app.open('/vela/library/music?m=title%3Aalbum-gapless-sweep-aac');
    await screen.getByTestId('music-play').tap();
    await screen.getByTestId('bar-expand').tap();
    const toggle = screen.getByTestId('now-playing-toggle');
    await expect(toggle).toHaveAttribute('aria-label', 'Pause', { timeout: 30_000 });
    await toggle.tap();
    await expect(toggle).toHaveAttribute('aria-label', 'Play');
    const slider = page.getByTestId('now-playing-scrubber');
    await slider.waitFor();
    const box = (await slider.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => Math.round(await fillPercent(slider))).toBe(50);
    await app.screenshot('now-playing-midpoint');
    await toggle.tap();
    await expect.poll(() => fillPercent(slider)).toBeGreaterThan(51);
  } finally {
    await app.open('/vela/');
    expect((await page.request.put(watch, { data: before })).status()).toBe(200);
  }
});
