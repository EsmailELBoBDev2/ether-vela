import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';
import { waitForVideoPlayback } from './player-ready';

test('an incompatible original MKV starts once through its brokered HLS remux', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  const title = 'title-1-1';
  const watchUrl = `${origin}/__admin/download-watch/${title}`;
  const before = await fetch(watchUrl);
  expect(before.ok).toBe(true);
  const watch = await before.text();
  const fault = (originalMkv: boolean) => fetch(`${origin}/__admin/faults`, {
    method: 'POST', body: JSON.stringify({ originalMkv }),
  });
  await page.addInitScript(() => {
    // An exposed API is insufficient when the device cannot allocate an adapter.
    Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => null } });
    if (!window.VideoFrame) Object.defineProperty(window, 'VideoFrame', { value: class {} });
    const canPlayType = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (mime) {
      return mime.includes('matroska') ? 'maybe' : canPlayType.call(this, mime);
    };
  });
  const starts: unknown[] = [];
  const switches: string[] = [];
  const originalReads: string[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/direct.mkv')) originalReads.push(path);
    if (request.method() !== 'POST') return;
    if (path.endsWith('/playback')) starts.push(request.postDataJSON().client);
    if (path.endsWith('/commands')) {
      const command = request.postDataJSON();
      if (command.kind === 'switch') switches.push(command.pathId);
    }
  });
  try {
    expect((await fault(true)).status).toBe(200);
    await app.open(`/vela/watch/${title}?positionSeconds=0`);
    await waitForVideoPlayback(browser, screen);
    expect(starts).toHaveLength(1);
    expect(starts[0]).not.toHaveProperty('originalPlayback');
    expect(switches).toEqual(['remux']);
    expect(originalReads).toEqual([]);
  } finally {
    await app.open('/vela/');
    expect((await fault(false)).status).toBe(200);
    expect((await fetch(watchUrl, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: watch,
    })).status).toBe(200);
  }
});
