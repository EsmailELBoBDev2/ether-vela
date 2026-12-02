import { expect } from 'e2e';
import { describe, test, type Browser } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { videoState, waitForVideoPlayback } from './player-ready';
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

  test('double taps on the halves of the picture step ten seconds, further taps add to the run, and the controls stay as they were', async ({ app, browser, screen }) => {
    await signInMockViewer(app, screen);
    test.skip(!await browser.evaluate(() => /Chrome/.test(navigator.userAgent)), 'Touches are sent through Chromium');
    const restore = await watchState(browser);
    const touch = await touchScreen(browser);
    try {
      await app.open('/vela/watch/' + FILM + '?positionSeconds=60');
      await waitForVideoPlayback(browser, screen);
      await expect.poll(() => controlsShown(browser), { timeout: 15_000 }).toBe(false);
      const stage = await screen.getByTestId('player-stage-input').boundingBox();
      expect(stage).not.toBeNull();
      const tap = (share: number) => touch.tap(stage!.x + stage!.width * share, stage!.y + stage!.height * 0.4);
      const badge = screen.getByTestId('player-tap-skip');
      /** The film settles this many seconds from where it was, give or take what played meanwhile. */
      const settlesAt = (from: number, seconds: number) => expect.poll(async () => {
        const video = await videoState(browser);
        return !video.seeking && video.position - from >= seconds - 1 && video.position - from < seconds + 8;
      }, { timeout: 10_000 }).toBe(true);

      // Right half, the controls resting: two taps step forward, a third adds ten more to the same badge.
      let from = (await videoState(browser)).position;
      await tap(0.75);
      await tap(0.75);
      await expect(badge).toHaveText('+10 sec');
      await tap(0.75);
      await expect(badge).toHaveText('+20 sec');
      await settlesAt(from, 20);
      await expect(badge).toBeHidden();
      expect(await controlsShown(browser)).toBe(false);

      // Left half: back ten.
      from = (await videoState(browser)).position;
      await tap(0.25);
      await tap(0.25);
      await expect(badge).toHaveText('−10 sec');
      await settlesAt(from, -10);
      await expect(badge).toBeHidden();
      expect(await controlsShown(browser)).toBe(false);

      // One tap on each half is two taps: the controls come up and rest again, and nothing steps.
      from = (await videoState(browser)).position;
      await tap(0.25);
      await tap(0.75);
      await new Promise(resolve => setTimeout(resolve, 600));
      expect(await badge.isVisible()).toBe(false);
      expect(await controlsShown(browser)).toBe(false);
      await settlesAt(from, 0);

      // With the controls standing over a paused film, a double tap steps and they stay. The tap
      // that brings them up is on the other half, so it cannot pair with the taps that follow.
      await tap(0.25);
      await expect.poll(() => controlsShown(browser)).toBe(true);
      await screen.getByTestId('player-toggle').tap();
      await expect(screen.getByTestId('player-toggle')).toHaveAttribute('aria-label', 'Play');
      from = (await videoState(browser)).position;
      await tap(0.75);
      await tap(0.75);
      await expect(badge).toHaveText('+10 sec');
      await expect.poll(async () => Math.abs((await videoState(browser)).position - from - 10) < 1, { timeout: 10_000 }).toBe(true);
      expect(await controlsShown(browser)).toBe(true);
      await expect(badge).toBeHidden();

      // Two quick taps on a control are that control's: play and pause again, no step.
      const toggle = await screen.getByTestId('player-toggle').boundingBox();
      expect(toggle).not.toBeNull();
      from = (await videoState(browser)).position;
      await touch.tap(toggle!.x + toggle!.width / 2, toggle!.y + toggle!.height / 2);
      await touch.tap(toggle!.x + toggle!.width / 2, toggle!.y + toggle!.height / 2);
      await new Promise(resolve => setTimeout(resolve, 600));
      expect(await badge.isVisible()).toBe(false);
      expect(Math.abs((await videoState(browser)).position - from)).toBeLessThan(2);
      await screen.getByRole('button', 'Close player').tap();
    } finally {
      await touch.restore();
      await app.open('/vela/');
      await restore();
    }
  });
});
