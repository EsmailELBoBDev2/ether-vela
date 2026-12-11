import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

test('a top WebVTT cue clears the title row and returns when the controls hide', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const origin = new URL(await browser.url()).origin;
  const sidecar = '/__admin/sidecar';
  const watch = '/__admin/download-watch/title-1-1';
  const read = async (path: string) => {
    const response = await fetch(origin + path);
    expect(response.status).toBe(200);
    return response.json();
  };
  const write = async (path: string, value: unknown, method = 'POST') => {
    const response = await fetch(origin + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
    });
    expect(response.status).toBe(200);
  };
  const savedWatch = await read(watch);
  const savedSidecar = await read(sidecar);
  const subtitleTop = () => browser.evaluate(() => {
    for (const element of document.querySelectorAll('[data-testid="watch-stage"] *')) {
      const canvas = element.shadowRoot?.querySelector<HTMLCanvasElement>('[data-vela-subtitle]');
      const pixels = canvas?.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
      const ink = pixels?.findIndex((value, index) => index % 4 === 3 && value > 0) ?? -1;
      if (canvas && ink >= 0) {
        const bounds = canvas.getBoundingClientRect();
        return bounds.top + Math.floor(ink / (canvas.width * 4)) * bounds.height / canvas.height;
      }
    }
    return -1;
  });
  try {
    await write(sidecar, { enabled: true, selected: true, pathId: 'remux', windowed: true });
    await app.open('/vela/watch/title-1-1?positionSeconds=89');
    await waitForVideoPlayback(browser, screen);
    await browser.mouse.move(480, 350);
    const close = screen.getByTestId('player-close');
    await expect(close).toBeVisible();
    const titleBottom = await browser.evaluate(() =>
      document.querySelector('[data-testid="player-close"]')!.getBoundingClientRect().bottom);
    await expect.poll(subtitleTop).toBeGreaterThan(titleBottom);
    await app.screenshot('top-cue-controls-shown');

    await expect.poll(async () => {
      const y = await subtitleTop();
      return y >= 0 && y < titleBottom;
    }).toBe(true);
    await app.screenshot('top-cue-controls-hidden');
  } finally {
    await app.open('/vela/');
    await write(sidecar, savedSidecar);
    await write(watch, savedWatch, 'PUT');
  }
});
