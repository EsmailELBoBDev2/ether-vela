import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { fixtureDurationSeconds } from '../../../mock-server/media';
import { trickplayDir } from '../../../mock-server/trickplay';
import { signInMockViewer } from './sign-in';
import { waitForVideoPlayback } from './player-ready';

test('a mouse over the timeline previews the time and thumbnail without seeking', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  await page.setViewportSize({ width: 1440, height: 900 });
  // The shared fixture has no thumbnails: the mock offers these sheets of numbered frames while they exist.
  const made = existsSync(trickplayDir) ? undefined : Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 3200; canvas.height = 1800;
    const draw = canvas.getContext('2d')!;
    draw.font = '90px sans-serif'; draw.textAlign = 'center';
    for (let i = 0; i < 100; i++) {
      const x = i % 10 * 320, y = Math.floor(i / 10) * 180;
      draw.fillStyle = `hsl(${i * 36} 60% 40%)`; draw.fillRect(x, y, 320, 180);
      draw.fillStyle = '#fff'; draw.fillText(String(i), x + 160, y + 120);
    }
    return canvas.toDataURL('image/jpeg').split(',')[1]!;
  }), 'base64');
  if (made) {
    await mkdir(trickplayDir, { recursive: true });
    for (let sheet = 0; sheet * 100 < fixtureDurationSeconds; sheet++) await writeFile(`${trickplayDir}/${sheet}.jpg`, made);
  }
  const saved = await browser.evaluate(async () => (await fetch('/__admin/download-watch/title-1-1')).json());
  try {
    await app.open('/vela/watch/title-1-1?positionSeconds=20');
    await waitForVideoPlayback(browser, screen);
    await page.mouse.move(720, 440);
    await page.keyboard.press('k');
    const scrubber = page.getByTestId('player-scrub');
    const bubble = page.getByTestId('player-scrub-bubble');
    const box = (await scrubber.boundingBox())!;
    const before = Number(await scrubber.getAttribute('aria-valuenow'));
    const duration = Number(await scrubber.getAttribute('aria-valuemax'));
    expect(await bubble.count()).toBe(0);

    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.25, y);
    await expect.poll(() => bubble.count()).toBe(1);
    const label = async () => (await bubble.innerText()).trim().split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
    expect(Math.abs(await label() - duration * 0.25)).toBeLessThanOrEqual(2);
    // The sheet arrives and its frame is drawn above the time.
    await expect.poll(() => bubble.locator('img').count()).toBeGreaterThan(0);
    await expect.poll(async () => (await bubble.boundingBox())!.height).toBeGreaterThan(60);
    if (process.env.VELA_E2E_SHOTS) await page.screenshot({ path: `${process.env.VELA_E2E_SHOTS}/scrub-hover.png` });

    // Moving on keeps a frame in the bubble, and nothing has been sought.
    await page.mouse.move(box.x + box.width * 0.3, y);
    expect((await bubble.boundingBox())!.height).toBeGreaterThan(60);
    expect(Math.abs(Number(await scrubber.getAttribute('aria-valuenow')) - before)).toBeLessThanOrEqual(2);

    await page.mouse.move(720, 440);
    await expect.poll(() => bubble.count()).toBe(0);
    // A click there still seeks.
    await page.mouse.click(box.x + box.width * 0.5, y);
    await expect.poll(async () => Math.abs(Number(await scrubber.getAttribute('aria-valuenow')) - duration * 0.5)).toBeLessThanOrEqual(3);
  } finally {
    if (made) await rm(trickplayDir, { recursive: true });
    await browser.evaluate(async saved => {
      await fetch('/__admin/download-watch/title-1-1', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(saved) });
      return null;
    }, saved);
  }
});

test('a mouse over a live timeline without thumbnails previews the time and keeps the player', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  await page.setViewportSize({ width: 1440, height: 900 });
  await app.open('/vela/watch/channel-1?kind=channel');
  await waitForVideoPlayback(browser, screen);
  const scrubber = page.getByTestId('player-scrub');
  const bubble = page.getByTestId('player-scrub-bubble');
  await page.mouse.move(720, 440);
  await scrubber.waitFor();
  const box = (await scrubber.boundingBox())!;
  for (const fraction of [0.6, 0.7]) {
    await page.mouse.move(box.x + box.width * fraction, box.y + box.height / 2);
    await expect.poll(() => bubble.count()).toBe(1);
  }
  await page.mouse.move(720, 440);
  await expect.poll(() => bubble.count()).toBe(0);
  expect(await scrubber.count()).toBe(1);
});
