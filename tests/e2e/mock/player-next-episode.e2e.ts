import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

test('the narrow phone Next button offers Undo and only advances on a timely second press', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.addInitScript(() => {
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const result = matchMedia(query);
      if (query === '(pointer: coarse)') Object.defineProperty(result, 'matches', { value: true });
      return result;
    };
  });
  const paths = ['episode-1-2', 'episode-1-3'].map(id => '/__admin/download-watch/' + id);
  const saved = await page.evaluate(paths => Promise.all(paths.map(async path => ({ path, data: await (await fetch(path)).json() }))), paths);
  try {
    await app.open('/vela/watch/episode-1-2?positionSeconds=30');
    await waitForVideoPlayback(browser, screen);
    await page.mouse.move(90, 100);
    await page.getByTestId('player-toggle').click();
    await page.clock.install();
    const next = page.getByTestId('player-phone-controls').getByTestId('player-next-episode');
    const nextLabel = await next.getAttribute('aria-label');
    expect(nextLabel).toMatch(/^Next episode: /);
    await expect(screen.getByTestId('player-volume-button')).toHaveCount(0);
    await page.getByTestId('player-more-button').click();
    await expect(screen.getByTestId('player-volume-button')).toBeVisible();
    await page.keyboard.press('Escape');

    await next.click();
    await expect(screen.getByText(nextLabel!.slice('Next episode: '.length) + ' · Tap Next again to play')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/vela/watch/episode-1-2');
    await page.getByTestId('player-next-undo').click();
    await expect(screen.getByTestId('player-next-confirmation')).toHaveCount(0);

    await next.click();
    await page.clock.runFor(3000);
    await expect(screen.getByTestId('player-next-confirmation')).toHaveCount(0);
    await next.click();
    expect(new URL(page.url()).pathname).toBe('/vela/watch/episode-1-2');
    await next.click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/vela/watch/episode-1-3');
  } finally {
    await app.open('/vela/');
    expect(await page.evaluate(saved => Promise.all(saved.map(async ({ path, data }) => (await fetch(path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    })).status)), saved)).toEqual([200, 200]);
  }
});
