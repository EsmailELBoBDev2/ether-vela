import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback } from './player-ready';
import { signInMockViewer } from './sign-in';

test('a fixed quality survives a stall that replaces the playback session', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  const titleId = 'title-1-1';
  const watch = `${origin}/__admin/download-watch/${titleId}`;
  const trace = `${origin}/__admin/video-playback-trace`;
  const savedWatch = await (await page.request.get(watch)).json();
  const starts = async () => (await (await page.request.get(trace)).json()).starts as { sessionId?: string }[];
  const switches: { sessionId: string; pathId: string }[] = [];
  const stalls = new Set<string>();
  page.on('request', request => {
    if (request.method() !== 'POST') return;
    const session = new URL(request.url()).pathname.match(/^\/vela\/v0\/sessions\/([^/]+)\/(commands|observations)$/);
    if (!session) return;
    const body = request.postDataJSON();
    if (session[2] === 'commands' && body?.kind === 'switch') {
      switches.push({ sessionId: session[1]!, pathId: body.pathId });
    }
    if (session[2] === 'observations' && body?.idempotencyKey?.startsWith('stall-')) stalls.add(session[1]!);
  });
  try {
    expect((await page.request.post(trace, { data: { titleId, stallFixedQuality: true } })).status()).toBe(200);
    await app.open(`/vela/watch/${titleId}?positionSeconds=30`);
    await waitForVideoPlayback(browser, screen);
    const first = (await starts())[0]?.sessionId;
    expect(first).toBeTruthy();
    const quality = screen.getByTestId('player-quality-button');
    const fixedLabel = /^540p(?:,|$)/;
    const fixed = screen.getByRole('radio', fixedLabel);
    await browser.mouse.move(120, 120);
    await quality.tap();
    await expect(fixed).toHaveAttribute('aria-checked', 'false');
    await fixed.press('Enter');
    await expect.poll(() => switches.some(s => s.sessionId === first && s.pathId === 'quality-540p')).toBe(true);

    await expect.poll(() => stalls.has(first!), { timeout: 65_000 }).toBe(true);
    await expect.poll(async () => (await starts()).length).toBe(2);
    const replacement = (await starts())[1]?.sessionId;
    expect(replacement).toBeTruthy();
    expect(replacement).not.toBe(first);
    await expect.poll(() => switches.filter(s => s.sessionId === replacement)).toEqual([
      { sessionId: replacement, pathId: 'quality-540p' },
    ]);
    await waitForVideoPlayback(browser, screen, 540);
    await browser.mouse.move(120, 120);
    if (!(await fixed.isVisible())) await quality.tap();
    await expect(fixed).toHaveAttribute('aria-checked', 'true');
    await expect(screen.getByTestId('player-quality-auto')).toHaveAttribute('aria-checked', 'false');
    await page.getByRole('radio', { name: fixedLabel }).scrollIntoViewIfNeeded();
    await app.screenshot('fixed-quality-after-stall');
  } finally {
    try {
      await app.open('/vela/');
    } finally {
      expect((await page.request.delete(trace)).status()).toBe(200);
      expect((await page.request.put(watch, { data: savedWatch })).status()).toBe(200);
    }
  }
});
