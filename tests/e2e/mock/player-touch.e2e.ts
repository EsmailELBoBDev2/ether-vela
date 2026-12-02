import { expect } from 'e2e';
import { describe, test, type Browser } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

/** Whether the controls are drawn: a resting chrome keeps its place and fades out. */
function controlsShown(browser: Browser) {
  return browser.evaluate(() => {
    let node = document.querySelector('[data-testid="player-toggle"]');
    if (!node) return false;
    for (; node; node = node.parentElement) if (getComputedStyle(node).opacity === '0') return false;
    return true;
  });
}

/** A phone's browser for the page while its flag is set: a coarse pointer and no mouse, and taps
 * that are real touches. The touches go through Chromium's own input, so Chromium only. */
async function touchScreen(browser: Browser) {
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('vela-e2e-touch') !== '1') return;
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = query => {
      const list = matchMedia(query);
      const coarse = /\(pointer:\s*coarse\)/.test(query);
      if (coarse || /\(pointer:\s*fine\)/.test(query)) Object.defineProperty(list, 'matches', { value: coarse });
      return list;
    };
  });
  await page.evaluate(() => sessionStorage.setItem('vela-e2e-touch', '1'));
  const input = await page.context().newCDPSession(page);
  await input.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  return {
    async tap(x: number, y: number) {
      await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async restore() {
      await input.send('Emulation.setTouchEmulationEnabled', { enabled: false });
      await input.detach();
      await page.evaluate(() => sessionStorage.removeItem('vela-e2e-touch'));
    },
  };
}

const FILM = 'title-1-1';

/** The film's watch state as the case found it; the answer puts it back. */
async function watchState(browser: Browser) {
  const before = await browser.evaluate(async id => {
    const response = await fetch('/__admin/download-watch/' + id);
    if (!response.ok) throw new Error('Reading mock watch state failed');
    return response.json();
  }, FILM);
  return async () => {
    expect(await browser.evaluate(async ({ before, id }) => (await fetch('/__admin/download-watch/' + id, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(before),
    })).status, { before, id: FILM })).toBe(200);
  };
}

describe('Player touch release gate', () => {
  test('a tap on the picture of a playing film shows the resting controls and the next tap hides them', async ({ app, browser, screen }) => {
    await signInMockViewer(app, screen);
    test.skip(!await browser.evaluate(() => /Chrome/.test(navigator.userAgent)), 'Touches are sent through Chromium');
    const restore = await watchState(browser);
    const touch = await touchScreen(browser);
    try {
      await app.open('/vela/watch/' + FILM + '?positionSeconds=0');
      await waitForVideoPlayback(browser, screen);
      // Left alone, the controls rest after a few seconds.
      await expect.poll(() => controlsShown(browser), { timeout: 15_000 }).toBe(false);
      const stage = await screen.getByTestId('player-stage-input').boundingBox();
      expect(stage).not.toBeNull();
      const tap = () => touch.tap(stage!.x + stage!.width / 2, stage!.y + stage!.height * 0.4);
      // Read once the finger has been off the screen a while: the controls stay up after the tap.
      const settled = () => new Promise(resolve => setTimeout(resolve, 600));
      await tap();
      await settled();
      expect(await controlsShown(browser)).toBe(true);
      await tap();
      await settled();
      expect(await controlsShown(browser)).toBe(false);
      await tap();
      await settled();
      expect(await controlsShown(browser)).toBe(true);
      await screen.getByRole('button', 'Close player').tap();
    } finally {
      await touch.restore();
      await app.open('/vela/');
      await restore();
    }
  });
});
