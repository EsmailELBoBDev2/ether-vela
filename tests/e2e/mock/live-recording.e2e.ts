import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForLaunchDismissal } from './launch-controls';
import { signInMockViewer } from './sign-in';

test('record and cancel a programme and its series from the guide', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const legacy = process.env.VELA_MOCK_LIVE_RECORDING === 'legacy';
  const mutations: { path: string; method: string; body: unknown; key: string | undefined }[] = [];
  page.on('request', request => {
    const path = new URL(request.url()).pathname;
    const method = request.method();
    if (path.startsWith('/vela/v0/live/recording') && (method === 'POST' || method === 'DELETE')) {
      mutations.push({ path, method, body: request.postDataJSON(), key: request.headers()['idempotency-key'] });
    }
  });
  const fixture = async (catchUpFixture: boolean) => {
    const ok = await page.evaluate(async enabled => (await fetch('/__admin/faults', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ catchUpFixture: enabled }),
    })).ok, catchUpFixture);
    expect(ok).toBe(true);
  };
  const record = screen.getByTestId('guide-record');
  const recordSeries = screen.getByTestId('guide-record-series');
  const cancelSeries = screen.getByTestId('guide-cancel-series');
  const stop = screen.getByTestId('guide-stop-recording');

  await fixture(true);
  try {
    await app.open('/vela/live');
    await waitForLaunchDismissal(screen);
    const title = page.getByRole('region', { name: 'Selected programme' }).getByRole('heading');
    await expect.poll(() => title.innerText()).toBe('Live Match');
    await expect(record).toBeVisible();

    await recordSeries.tap();
    await expect(cancelSeries).toBeVisible();
    await expect(recordSeries).toHaveCount(0);
    await expect(stop).toBeVisible();
    await cancelSeries.tap();
    await expect(cancelSeries).toHaveCount(0);
    await expect(stop).toBeVisible();

    await stop.tap();
    await expect(record).toBeVisible();
    await record.tap();
    await expect(stop).toBeVisible();
    await expect(record).toHaveCount(0);
    await stop.tap();
    await expect(record).toBeVisible();

    expect(mutations[0]?.path).toBe(legacy ? '/vela/v0/live/recordings' : '/vela/v0/live/recording-rules');
    expect(mutations.filter(request => request.method === 'DELETE')).toHaveLength(3);
    for (const deletion of mutations.filter(request => request.method === 'DELETE')) {
      expect(typeof deletion.key).toBe('string');
      if (legacy) expect(deletion.body).toEqual({ idempotencyKey: deletion.key });
      else expect(deletion.body).toBeNull();
    }
  } finally {
    try {
      if (await page.getByTestId('guide-cancel-series').isVisible()) await cancelSeries.tap();
      if (await page.getByTestId('guide-stop-recording').isVisible()) await stop.tap();
    } finally {
      await app.open('/vela/');
      await fixture(false);
    }
  }
});
