import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForLaunchDismissal } from './launch-controls';
import { signInMockViewer } from './sign-in';

test('record and cancel a programme and its series from the guide', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  await waitForLaunchDismissal(screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  await page.getByRole('link', { name: 'Live TV', exact: true }).click();

  const record = screen.getByTestId('guide-record');
  const recordSeries = screen.getByTestId('guide-record-series');
  const cancelSeries = screen.getByTestId('guide-cancel-series');
  const cancel = screen.getByTestId('guide-cancel-recording');
  const stop = screen.getByTestId('guide-stop-recording');
  const cancelAiring = page.getByTestId('guide-cancel-recording').or(page.getByTestId('guide-stop-recording'));

  await expect(record).toBeVisible();
  try {
    await record.tap();
    await cancelAiring.waitFor({ state: 'visible' });
    await expect(record).toHaveCount(0);
    await cancelAiring.click();
    await expect(record).toBeVisible();

    await recordSeries.tap();
    await expect(cancelSeries).toBeVisible();
    await expect(recordSeries).toHaveCount(0);
    await cancelSeries.tap();
    await expect(cancelSeries).toHaveCount(0);
  } finally {
    if (await page.getByTestId('guide-cancel-series').isVisible()) await cancelSeries.tap();
    if (await page.getByTestId('guide-cancel-recording').isVisible()) await cancel.tap();
    else if (await page.getByTestId('guide-stop-recording').isVisible()) await stop.tap();
    await expect(record).toBeVisible();
  }
});
