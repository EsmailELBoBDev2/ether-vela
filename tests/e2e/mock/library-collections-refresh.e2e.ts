import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('returning to Collections removes a deleted collection after revalidation', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const origin = await browser.evaluate(() => location.origin);
  const page = runningBrowserPage(origin);
  const setDeleted = (deleteFixtureCollection: boolean) =>
    page.request.post(new URL('/__admin/faults', origin).href, { data: { deleteFixtureCollection } });
  const collection = screen.getByText('Observatory Collection', { exact: true }).first();
  const collectionsPath = '/vela/v0/libraries/all/collections';
  const collectionsTab = screen.getByRole('tab', { name: 'Collections', exact: true }).first();

  let releaseRead!: () => void;
  const waitForRelease = new Promise<void>(resolve => { releaseRead = resolve; });

  try {
    await app.open('/vela/library/all');
    await collectionsTab.tap();
    await expect(collection).toBeVisible();
    await screen.getByRole('tab', { name: 'Library', exact: true }).first().tap();
    expect((await setDeleted(true)).status()).toBe(200);

    // Advance the browser's wall clock without waiting a minute or running scheduled timers.
    await page.clock.setFixedTime(await page.evaluate(() => Date.now() + 61_000));
    await page.route(url => url.pathname === collectionsPath, async route => {
      await waitForRelease;
      await route.continue();
    }, { times: 1 });
    const revalidated = page.waitForResponse(response => new URL(response.url()).pathname === collectionsPath);
    await collectionsTab.tap();
    await expect(collection).toBeVisible();
    await app.screenshot('collections-held-during-revalidation');
    releaseRead();
    const response = await revalidated;
    expect(response.status()).toBe(200);
    expect(await response.request().headerValue('if-none-match')).toMatch(/^"/);
    expect((await response.json()).items).toEqual([]);
    await expect(collection).toBeHidden();
    await app.screenshot('deleted-collection-removed');
  } finally {
    releaseRead();
    await page.clock.setFixedTime(new Date());
    expect((await setDeleted(false)).status()).toBe(200);
    await app.clearState();
  }
});
