import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import type { Bootstrap } from '@vela/protocol/types';
import { runningBrowserPage } from '../muted-browser';
import { reachHomeCollection } from './home-pagination';
import { signInMockViewer } from './sign-in';

test('Gallery Home switches between a compact menu and a TV rail and opens a network', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const bootstrap = '**/vela/v0/bootstrap**';
  const watchUrl = new URL('/__admin/download-watch/title-1-1', page.url()).href;
  const saved = await page.request.get(watchUrl);
  expect(saved.status()).toBe(200);
  const previousWatch = await saved.json();
  const setWatch = async (value: unknown) => {
    const result = await page.request.put(watchUrl, {
      data: JSON.stringify(value), headers: { 'Content-Type': 'application/json' },
    });
    expect(result.status()).toBe(200);
  };
  let resumeServed = false;
  // Keep the in-progress mock title as the only slide while measuring Restart.
  await page.route(bootstrap, async route => {
    const headers = route.request().headers();
    delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    if (!response.ok()) return route.fulfill({ response });
    const data = await response.json() as Bootstrap;
    const resume = data.heroes?.find(hero => hero.action.kind === 'resume');
    if (!resume) throw new Error('Mock Home is missing its Resume slide');
    await route.fulfill({ response, json: { ...data, heroes: [resume] } });
    resumeServed = true;
  });
  try {
    await setWatch({ favorite: false, watchlisted: false, ...previousWatch, played: false, positionSeconds: 60, durationSeconds: 5400 });
    await page.reload();
    await expect.poll(() => resumeServed).toBe(true);
    await browser.setViewport({ width: 390, height: 844 });
    await screen.getByTestId('profile-menu').tap();
    await screen.getByTestId('skin-picker').tap();
    await screen.getByRole('button', 'Gallery').tap();
    await expect(screen.getByTestId('hero-primary').first()).toBeVisible();
    await screen.getByTestId('mobile-navigation').tap();
    await expect(screen.getByRole('link', 'Movies', { exact: true })).toBeVisible();
    await screen.getByRole('button', 'Close navigation').press('Escape');
    await expect(screen.getByRole('button', 'Close navigation')).not.toBeVisible();
    await browser.setViewport({ width: 1920, height: 1080 });
    await expect.poll(() => browser.evaluate(() => {
      const rail = document.querySelector('[role="navigation"]')?.getBoundingClientRect();
      const action = document.querySelector('[data-testid="hero-more"]')?.getBoundingClientRect();
      return rail?.height === innerHeight && !!action && action.left >= rail.right;
    })).toBe(true);
    await expect.poll(() => browser.evaluate(() => {
      const primary = document.querySelector('[data-testid="hero-primary"]');
      const restart = document.querySelector('[aria-label="Restart"]');
      const more = document.querySelector('[data-testid="hero-more"]');
      return [primary, restart, more].map(el => el && [el.getBoundingClientRect().height, getComputedStyle(el.parentElement!).borderTopLeftRadius]);
    })).toEqual([[48, '5px'], [48, '5px'], [48, '5px']]);
    const more = screen.getByTestId('nav-more');
    await more.press('Enter');
    const books = screen.getByRole('link', 'Books', { exact: true });
    await expect(books).toBeVisible();
    await books.press('Escape');
    await expect(more).toBeFocused();
    await expect(books).not.toBeVisible();
    const harbor = '0000000000000001' + (6_850_000_000_000_000).toString(16).padStart(16, '0');
    const tile = screen.getByTestId('title-' + harbor);
    await reachHomeCollection(browser, tile);
    await tile.scrollIntoView();
    await expect.poll(() => browser.evaluate(id => {
      const rect = document.querySelector('[data-testid="network-art-' + id + '"]')?.getBoundingClientRect();
      return !!rect && rect.width > 0 && Math.abs(rect.width - rect.height) < 1;
    }, harbor)).toBe(true);
    await tile.press('Enter');
    await expect(screen.getByRole('heading', 'Trending on Harbor TV', { exact: true })).toBeVisible();
  } finally {
    await page.unroute(bootstrap);
    try {
      await setWatch(previousWatch);
    } finally {
      await app.clearState();
    }
  }
});
