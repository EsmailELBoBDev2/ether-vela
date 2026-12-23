import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

// Issue #228: on Live TV, Up/Down keeps tuning while the bar brought up by the
// channel change itself stands, until any other key enters the bar.
test('Arrow keys keep flipping channels under their own bar, then ArrowLeft enters it', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const path = async () => new URL(await browser.url()).pathname;
  const hiddenZones = () => page.locator('[data-player-focus-zone][inert]').count();
  try {
    await app.open('/vela/watch/channel-1?kind=channel');
    await waitForVideoPlayback(browser, screen);
    // The bar hides again; focus is on the picture, not on a bar control.
    await expect.poll(hiddenZones, { timeout: 15_000 }).toBe(2);
    await expect(screen.getByTestId('player-toggle')).not.toBeFocused();

    // Down tunes one channel and brings the bar up informationally.
    await page.keyboard.press('ArrowDown');
    await expect.poll(path, { timeout: 15_000 }).toBe('/vela/watch/channel-2');
    await expect.poll(hiddenZones).toBe(0);
    await expect(screen.getByTestId('player-toggle')).not.toBeFocused();

    // The next Down, with that bar still standing, tunes one more channel
    // instead of just navigating the bar, and focus stays off its controls.
    await page.keyboard.press('ArrowDown');
    await expect.poll(path, { timeout: 15_000 }).toBe('/vela/watch/channel-3');
    await expect.poll(hiddenZones).toBe(0);
    await expect(screen.getByTestId('player-toggle')).not.toBeFocused();

    // Any other key ends the flip: Left enters the bar on its play toggle and
    // tunes nothing.
    await page.keyboard.press('ArrowLeft');
    await expect(screen.getByTestId('player-toggle')).toBeFocused();
    expect(await path()).toBe('/vela/watch/channel-3');
  } finally {
    await app.open('/vela/');
  }
});
