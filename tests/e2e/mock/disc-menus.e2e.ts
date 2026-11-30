import { expect, type App, type Screen } from 'e2e';
import { describe, test, type Browser } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

async function openDisc(app: App, screen: Screen, id: string) {
  await app.open(`/vela/title/${id}`);
  await expect(screen.getByTestId('detail-play')).toBeVisible({ timeout: 30_000 });
  await screen.getByRole('button', 'Disc menu').tap();
  await expect(screen.getByTestId('disc-stage')).toBeVisible();
}

async function withWatchState(browser: Browser, id: string, run: () => Promise<void>) {
  const path = `/__admin/download-watch/${id}`;
  const previous = await browser.evaluate(async path => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Mock watch state: ${response.status}`);
    return await response.json() as unknown;
  }, path);
  try {
    await run();
  } finally {
    const response = await browser.evaluate(async ({ path, previous }) => {
      const result = await fetch(path, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(previous) });
      return { status: result.status, watch: await result.json() as unknown };
    }, { path, previous });
    expect(response).toEqual({ status: 200, watch: previous });
  }
}

function discResponse(page: ReturnType<typeof runningBrowserPage>, method: string, suffix = '') {
  return page.waitForResponse(response => response.request().method() === method &&
    new URL(response.url()).pathname.includes('/vela/v0/disc-sessions/') &&
    (!suffix || new URL(response.url()).pathname.endsWith(suffix)));
}

describe('Disc menus deterministic release gate', () => {
  test('DVD chapter selection plays to its end and Back deletes the disc session', async ({ app, browser, screen }) => {
    await signInMockViewer(app, screen);
    await withWatchState(browser, 'disc-dvd', async () => {
      const page = runningBrowserPage(new URL(await browser.url()).origin);
      await openDisc(app, screen, 'disc-dvd');
      const scene = screen.getByTestId('disc-scene');
      const scenes = screen.getByRole('button', 'Scene Selection');
      await expect(scenes).toBeVisible();
      await app.screenshot('disc-dvd-top-menu');
      await scene.press('ArrowDown');
      await expect(scenes).toHaveAttribute('aria-selected', 'true');
      await scene.press('Enter');
      await expect(screen.getByRole('button', 'Chapter 1')).toBeVisible();
      const playback = discResponse(page, 'POST', '/input');
      await scene.press('Enter');
      expect((await playback).request().postDataJSON()).toMatchObject({ action: 'activate', button: 'chapter-1' });
      await expect(screen.getByTestId('disc-play')).toBeVisible();
      const returned = page.waitForResponse(response => {
        if (response.request().method() !== 'POST' || !new URL(response.url()).pathname.endsWith('/input')) return false;
        const sent = response.request().postDataJSON();
        return sent.action === 'playback' && sent.event === 'ended';
      });
      await waitForVideoPlayback(browser, screen);
      expect((await returned).status()).toBe(200);
      await expect(scenes).toBeVisible();
      const deletion = discResponse(page, 'DELETE');
      await scene.press('Escape');
      expect((await deletion).status()).toBe(204);
      await expect(screen.getByRole('button', 'Disc menu')).toBeVisible();
    });
  });

  test('Blu-ray popup draws over the same playing player and resumes it', async ({ app, browser, screen }) => {
    await signInMockViewer(app, screen);
    await withWatchState(browser, 'disc-hdmv', async () => {
      const page = runningBrowserPage(new URL(await browser.url()).origin);
      await openDisc(app, screen, 'disc-hdmv');
      await screen.getByRole('button', 'Play Movie').tap();
      const play = page.getByTestId('disc-play');
      await expect(screen.getByTestId('disc-play')).toBeVisible();
      const original = await play.elementHandle();
      try {
        const popupButton = screen.getByRole('button', 'Popup menu');
        await expect(popupButton).toBeVisible();
        await popupButton.tap();
        await expect(screen.getByTestId('disc-popup')).toBeVisible();
        await expect(screen.getByRole('button', 'Resume')).toBeVisible();
        expect(await play.evaluate((node, original) => node === original, original)).toBe(true);
        await app.screenshot('disc-bluray-popup');
        await screen.getByRole('button', 'Resume').tap();
        await expect(screen.getByTestId('disc-popup')).toBeHidden();
        await expect(screen.getByTestId('disc-play')).toBeVisible();
        expect(await play.evaluate((node, original) => node === original, original)).toBe(true);
      } finally {
        await original?.dispose();
        if (await screen.getByTestId('disc-stage').isVisible()) {
          const deletion = discResponse(page, 'DELETE');
          await screen.getByTestId('disc-stage').press('Escape');
          expect((await deletion).status()).toBe(204);
        }
      }
    });
  });
});
