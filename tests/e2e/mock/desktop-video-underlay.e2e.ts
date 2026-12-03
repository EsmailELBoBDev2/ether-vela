import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('native video underlay hides Home through a title modal and restores it on exit', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 1280, height: 800 });
  await app.open('/vela/?skin=cinematic-doc');
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(await browser.evaluate(() => location.origin));
  await page.addInitScript(() => {
    const listeners = new Set<(event: { data: object }) => void>();
    Object.defineProperty(window, '__VELA_NATIVE_PLAYER__', { value: {
      version: 1,
      addEventListener: (_type: string, listener: (event: { data: object }) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: { data: object }) => void) => listeners.delete(listener),
      postMessage: (message: { kind: string; requestId?: string }) => {
        if (message.kind === 'capabilities') {
          queueMicrotask(() => {
            for (const listener of listeners) listener({ data: { kind: 'capabilities', requestId: message.requestId, error: true } });
          });
        }
      },
    } });
  });
  await page.reload();

  const hero = screen.getByTestId('hero-more').first();
  const watch = screen.getByTestId('watch-stage');
  const close = screen.getByTestId('player-close');
  const title = page.locator('a[href="/vela/title/title-1-1"]').first();
  const watchPath = '/__admin/download-watch/title-1-1';
  const before = await browser.evaluate(async path => (await (await fetch(path)).json()), watchPath);
  try {
    await expect(hero).toBeVisible();
    await title.click();
    await expect(hero).toBeVisible();
    await screen.getByTestId('detail-play').tap();
    await expect(watch).toBeVisible();
    await expect.poll(() => page.getByTestId('watch-stage').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
    await expect(hero).toBeHidden();
    await expect(screen.getByTestId('nav-Home').first()).toBeHidden();
    await browser.mouse.move(120, 120);
    await close.tap();
    await expect(watch).toBeHidden();
    await expect(hero).toBeVisible();
  } finally {
    if (await watch.isVisible()) {
      await browser.mouse.move(120, 120);
      await close.tap();
    }
    expect(await browser.evaluate(async ({ path, state }) => (await fetch(path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state),
    })).status, { path: watchPath, state: before })).toBe(200);
  }
});
