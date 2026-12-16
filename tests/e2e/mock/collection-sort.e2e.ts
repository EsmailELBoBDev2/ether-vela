import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { waitForLaunchDismissal } from './launch-controls';
import { signInMockViewer } from './sign-in';

const harbor = '0000000000000001' + (6_850_000_000_000_000).toString(16).padStart(16, '0');

test('collection sorting restarts paging and legacy collections hide Sort', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const reads: { sort: string | null; direction: string | null; cursor: string | null }[] = [];
  page.on('request', request => {
    const { pathname, searchParams } = new URL(request.url());
    if (pathname === `/vela/v0/collections/${harbor}`) reads.push({
      sort: searchParams.get('sort'), direction: searchParams.get('direction'), cursor: searchParams.get('cursor'),
    });
  });

  try {
    await browser.setViewport({ width: 390, height: 844 });
    await app.open(`/vela/collection/${harbor}?grid=1`);
    const sort = screen.getByTestId('collection-sort');
    const panel = screen.getByRole('dialog', 'Sort');
    const grid = page.getByTestId('collection-grid');
    const cards = grid.locator('a[data-testid^="title-title-2-"]');
    const order = () => cards.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-testid')));
    await expect(sort).toHaveAttribute('aria-label', 'Sort: Recommended order, Ascending');
    await expect.poll(async () => (await order()).slice(0, 3)).toEqual(['title-title-2-2', 'title-title-2-3', 'title-title-2-4']);

    await sort.tap();
    await expect(panel).toBeVisible();
    await app.screenshot('collection-sort-phone-390');
    await panel.getByRole('radio', 'Title').tap();
    await expect(sort).toHaveAttribute('aria-label', 'Sort: Title, Ascending');
    await panel.getByRole('radio', 'Descending').tap();
    await expect(sort).toHaveAttribute('aria-label', 'Sort: Title, Descending');
    await panel.getByRole('button', 'Done').tap();
    await expect(panel).toBeHidden();

    const descending = [3, 4, 6, 8, 2, 9, 5, 7].map(id => `title-title-2-${id}`);
    await expect.poll(async () => (await order()).slice(0, 3)).toEqual(descending.slice(0, 3));
    await page.getByTestId(descending[2]!).scrollIntoViewIfNeeded();
    await expect(screen.getByTestId(descending[5]!)).toBeVisible();
    await grid.evaluate(element => element.lastElementChild?.scrollIntoView({ block: 'end' }));
    await expect.poll(order).toEqual(descending);
    const sortedReads = reads.filter(read => read.sort === 'title' && read.direction === 'desc');
    expect(sortedReads.map(read => !!read.cursor)).toEqual([false, true, true]);
    expect(new Set(sortedReads.map(read => read.cursor)).size).toBe(3);

    await app.open('/vela/collection/row-2?grid=1');
    await expect(screen.getByRole('heading', 'An evening elsewhere')).toBeVisible();
    await expect(sort).toHaveCount(0);
  } finally {
    await app.clearState();
  }
});

test('TV remote enters the collection Sort panel and returns to its opener', async ({ app, browser, screen }) => {
  await app.open('/vela/');
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  const sort = screen.getByTestId('collection-sort');
  const panel = screen.getByRole('dialog', 'Sort');
  try {
    await page.addInitScript(() => {
      Object.assign(window, { __VELA_WEB_APP_HOST__: {
        name: 'Mock web TV', pointer: false, tv: { tvFocus: 'none', tvFormFactor: true, tvKeyboard: false },
        externalAuthPopup: false, nativeVideoCodecs: [], exit() {},
      } });
    });
    await page.goto('about:blank');
    await browser.setViewport({ width: 1920, height: 1080 });
    await app.open('/vela/');
    await screen.getByTestId('connect-address-open').tap();
    await screen.getByTestId('connect-address').fill(origin);
    await screen.getByTestId('connect-continue').press('Enter');
    await screen.getByRole('button', 'Sign in with a username instead').tap();
    await screen.getByRole('textbox', 'Username').fill('demo');
    await screen.getByRole('textbox', 'Password').fill('vela');
    await screen.getByRole('button', 'Sign in').press('Enter');
    await expect(screen.getByRole('navigation')).toBeVisible();
    await app.open(`/vela/collection/${harbor}?grid=1`);
    await sort.scrollIntoView();
    await waitForLaunchDismissal(screen);
    await page.getByTestId('collection-sort').focus();
    await expect(sort).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(panel).toBeVisible();
    const done = panel.getByRole('button', 'Done');
    await expect(done).toBeFocused();
    await done.press('ArrowDown');
    await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('radio');
    await app.screenshot('collection-sort-dpad-1920');
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(sort).toBeFocused();

  } finally {
    await app.clearState();
  }
});
