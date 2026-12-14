import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback, waitForVideoReady } from './player-ready';
import { signInMockViewer } from './sign-in';

test('broker PGS keeps a cue through an empty window and clears it after a seek', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  const title = 'title-1-1';
  const faults = '/__admin/faults';
  const watch = '/__admin/download-watch/' + title;
  const read = async (path: string) => {
    const response = await fetch(origin + path);
    expect(response.status).toBe(200);
    return response.json();
  };
  const write = async (path: string, body: unknown, method = 'POST') => {
    const response = await fetch(origin + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    expect(response.status).toBe(200);
  };
  const savedWatch = await read(watch);
  const { imageSubtitleWindows } = await read(faults);
  const status = new Map<string, number[]>();
  let selection: unknown;
  let burnRequests = 0;
  let burnPath: unknown;
  page.on('request', request => {
    if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/commands') &&
        request.postDataJSON()?.burnImageSubtitles === true) burnRequests++;
  });
  page.on('response', async response => {
    const url = new URL(response.url());
    if (url.pathname === '/vela/v0/playback' && response.ok()) {
      const plan = await response.json();
      selection = plan.selectedSubtitleTrackId;
    }
    if (url.pathname.endsWith('/commands') && response.ok() &&
        response.request().postDataJSON()?.burnImageSubtitles === true) {
      const plan = await response.json();
      burnPath = plan.selectedPathId;
    }
    const window = url.searchParams.get('window');
    if (!url.pathname.endsWith('/subtitles/7.pgs')) return;
    const key = window ?? 'listing';
    status.set(key, [...(status.get(key) ?? []), response.status()]);
  });
  const scrub = screen.getByTestId('player-scrub');
  const seek = async (position: number) => {
    const max = Number(await scrub.getAttribute('aria-valuemax'));
    const box = await page.getByTestId('player-scrub').boundingBox();
    if (!box || !max) throw new Error('Playback scrubber is unavailable');
    await page.mouse.click(box.x + box.width * position / max, box.y + box.height / 2);
    await expect.poll(async () => Math.abs(Number(await scrub.getAttribute('aria-valuenow')) - position)).toBeLessThan(2);
    await waitForVideoReady(browser, screen);
    await expect(screen.getByTestId('player-status')).toBeHidden();
  };
  const painted = () => browser.evaluate(() => {
    for (const element of document.querySelectorAll('[data-testid="watch-stage"] *')) {
      const canvas = element.shadowRoot?.querySelector<HTMLCanvasElement>('[data-vela-subtitle]');
      const rgba = canvas?.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
      if (rgba?.some((value, i) => i % 4 === 3 && value > 0)) return true;
    }
    return false;
  });
  try {
    await write(faults, { imageSubtitleWindows: true });
    await app.open('/vela/watch/' + title + '?positionSeconds=29');
    await waitForVideoPlayback(browser, screen);
    const declared = (await read('/__e2e/last-playback')).client;
    expect(declared.imageSubtitleWindowFormats).toEqual(['pgs', 'vobsub']);
    await expect.poll(() => selection).toBe('7');
    await expect.poll(() => status.get('listing')).toContain(200);
    await screen.getByTestId('player-toggle').press('Enter');
    await expect(screen.getByTestId('player-toggle')).toHaveAttribute('aria-label', 'Play');
    await expect.poll(() => status.get('0')).toContain(202);
    await expect.poll(() => status.get('0')).toContain(200);
    await seek(45);
    await expect.poll(() => status.get('1')).toContain(200);
    await expect.poll(painted).toBe(true);
    await app.screenshot('pgs-cue-in-empty-window');
    await seek(70);
    await expect.poll(() => status.get('2')).toContain(200);
    await expect.poll(painted).toBe(false);
    expect(burnRequests).toBe(0);
    await seek(95);
    await expect.poll(() => status.get('3')).toContain(502);
    await expect.poll(() => burnPath).toBe('transcode');
    await expect.poll(() => burnRequests).toBe(1);
  } finally {
    await app.open('/vela/');
    await write(faults, { imageSubtitleWindows });
    await write(watch, savedWatch, 'PUT');
  }
});
