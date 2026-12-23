import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('a title enters and leaves the Home Watchlist without a restart', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const title = '/vela/title/title-1-2';
  const page = runningBrowserPage(await browser.evaluate(() => location.origin));
  const card = page.locator('a[href="/vela/title/title-1-2"]');
  const watchlistCard = page.getByRole('heading', { name: 'Watchlist', exact: true })
    .locator('xpath=ancestor::*[.//a[@href="/vela/title/title-1-2"]][1]')
    .locator('a[href="/vela/title/title-1-2"]');
  const add = screen.getByRole('button', 'Add to watchlist');
  const remove = screen.getByRole('button', 'Remove from watchlist');
  const watchlist = screen.getByRole('heading', 'Watchlist');
  await expect(watchlist).toHaveCount(0);
  try {
    await card.first().click();
    await expect(add).toBeVisible();
    await add.tap();
    await expect(remove).toBeEnabled();
    await screen.getByTestId('detail-close').tap();
    await expect(watchlist).toBeVisible();
    await expect.poll(() => watchlistCard.count()).toBe(1);
    await watchlistCard.scrollIntoViewIfNeeded();
    await app.screenshot('watchlist-added');

    await watchlistCard.click();
    await expect(remove).toBeVisible();
    await remove.tap();
    await expect(add).toBeEnabled();
    await screen.getByTestId('detail-close').tap();
    await expect(screen.getByTestId('nav-Home')).toBeVisible();
    await expect(watchlist).toHaveCount(0);
    await app.screenshot('watchlist-removed');
  } finally {
    await app.open(title);
    await expect(screen.getByRole('heading', 'A Map of Quiet Stars')).toBeVisible();
    if (await remove.isVisible()) await remove.tap();
    await expect(add).toBeEnabled();
  }
});

describe('Watchlist tab', () => {
  test('add from a card menu, open the tab, sort, filter, remove, and stay on the empty page', async ({ app, browser, screen }) => {
    await signInMockViewer(app, screen);
    await browser.setViewport({ width: 1440, height: 900 });
    const page = runningBrowserPage(new URL(await browser.url()).origin);
    const card = page.locator('a[href="/vela/title/title-1-2"]').first();
    const tab = screen.getByRole('link', 'Watchlist');
    await expect(tab).toHaveCount(0);
    try {
      await card.click({ button: 'right' });
      await expect(screen.getByRole('menu', 'Actions for A Map of Quiet Stars')).toBeVisible();
      await screen.getByRole('menuitem', 'Add to watchlist').tap();
      await expect(tab).toBeVisible();
      await tab.tap();
      await expect.poll(() => browser.evaluate(() => new URL(location.href).pathname)).toBe('/vela/library/@vela-watchlist');
      await expect.poll(() => page.locator('a[href^="/vela/title/title-1-2?library="]:visible').count()).toBe(1);

      // A plain list: no recommendations or collections, and no search the list cannot answer.
      expect(await page.getByRole('tab').filter({ visible: true }).count()).toBe(0);
      expect(await page.getByPlaceholder('Search this library').filter({ visible: true }).count()).toBe(0);
      await page.locator('a[href^="/vela/title/title-1-2?library="]:visible').click();
      await expect(screen.getByTestId('detail-close')).toBeVisible();
      await screen.getByTestId('detail-close').tap();
      await expect.poll(() => browser.evaluate(() => new URL(location.href).pathname)).toBe('/vela/library/@vela-watchlist');
      await expect.poll(() => page.locator('a[href^="/vela/title/title-1-2?library="]:visible').count()).toBe(1);
      await page.reload();
      await expect.poll(() => page.locator('a[href^="/vela/title/title-1-2?library="]:visible').count()).toBe(1);
      expect(await browser.evaluate(() => new URL(location.href).pathname)).toBe('/vela/library/@vela-watchlist');

      await screen.getByTestId('library-sort').first().tap();
      await screen.getByRole('radio', 'Title').tap();
      await screen.getByRole('button', 'Done').tap();
      await expect.poll(() => browser.evaluate(() => new URL(location.href).search)).toContain('sort=title');

      await screen.getByTestId('library-filters').first().tap();
      await screen.getByRole('radio', 'Series').tap();
      await screen.getByRole('button', 'Done').tap();
      await expect(screen.getByText('Nothing matches these filters')).toBeVisible();
      await screen.getByTestId('library-filters').first().tap();
      await screen.getByRole('radio', 'All kinds').tap();
      await screen.getByRole('button', 'Done').tap();
      await expect.poll(() => page.locator('a[href^="/vela/title/title-1-2?library="]:visible').count()).toBe(1);

      await page.locator('a[href^="/vela/title/title-1-2?library="]:visible').first().click({ button: 'right' });
      await screen.getByRole('menuitem', 'Remove from watchlist').tap();
      await expect(screen.getByText('Nothing matches these filters')).toBeVisible();
      await expect.poll(() => browser.evaluate(() => new URL(location.href).pathname)).toBe('/vela/library/@vela-watchlist');
      await expect(tab).toHaveCount(0);
    } finally {
      await app.open('/vela/title/title-1-2');
      const remove = screen.getByRole('button', 'Remove from watchlist');
      if (await remove.isVisible()) await remove.tap();
      await app.clearState();
    }
  });
});
