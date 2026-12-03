import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

test('the pointer hides with the idle player chrome and returns on movement', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const path = '/__admin/download-watch/title-1-1';
  const saved = await browser.evaluate(async path => (await (await fetch(path)).json()), path);
  const cursor = () => browser.evaluate(() => {
    const stage = document.querySelector('[data-testid="watch-stage"]');
    if (!stage) throw new Error('Expected a watch stage');
    const bounds = stage.getBoundingClientRect();
    const target = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    return {
      stage: getComputedStyle(stage).cursor,
      hitHidden: !!target && stage.contains(target) && getComputedStyle(target).cursor === 'none',
    };
  });
  try {
    await app.open('/vela/watch/title-1-1?positionSeconds=0');
    await waitForVideoPlayback(browser, screen);
    await browser.mouse.move(480, 350);
    await expect.poll(cursor).toEqual({ stage: 'auto', hitHidden: false });
    await expect.poll(cursor).toEqual({ stage: 'none', hitHidden: true });
    await browser.mouse.move(481, 351);
    await expect.poll(cursor).toEqual({ stage: 'auto', hitHidden: false });
  } finally {
    await app.open('/vela/');
    expect(await browser.evaluate(async ({ path, saved }) => (await fetch(path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(saved),
    })).status, { path, saved })).toBe(200);
  }
});
