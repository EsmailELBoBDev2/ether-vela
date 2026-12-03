import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { signInMockViewer } from './sign-in';

describe('Home collection pages', () => {
  test('opens shelves in server order and See all opens the full collection', async ({ agent, app, browser, screen }) => {
    await signInMockViewer(app, screen);
    try {
      const collection = screen.getByTestId('title-row-2');
      await browser.mouse.move(720, 700);
      await expect.poll(async () => {
        if (await collection.isVisible()) return true;
        await browser.mouse.wheel(0, 1_200);
        return false;
      }, { timeout: 30_000 }).toBe(true);
      const href = await collection.getAttribute('href');
      const target = new URL(href ?? '', 'http://mock.invalid');
      expect(target.pathname).toBe('/vela/collection/row-2');
      expect(target.searchParams.get('row')).toMatch(/^square-collections~[0-9]+$/);
      await collection.tap();

      const heading = screen.getByRole('heading', 'An evening elsewhere');
      await expect(heading).toBeVisible();
      await expect(screen.getByText('Explore this collection in curated shelves.')).toBeVisible();
      const ranked = screen.getByRole('heading', 'Collection Top Picks');
      const shaped = screen.getByRole('heading', 'More from this Collection');
      await expect(ranked).toBeVisible();
      await expect(shaped).toBeVisible();
      expect(await browser.evaluate(() => [...document.querySelectorAll('[role="heading"], h2')]
        .map(node => node.textContent)
        .filter(name => name === 'Collection Top Picks' || name === 'More from this Collection')))
        .toEqual(['Collection Top Picks', 'More from this Collection']);

      const shelves = screen.getByTestId('collection-shelves');
      const movie = shelves.getByTestId('title-title-2-2');
      await expect(movie).toHaveAttribute('href', '/vela/title/title-2-2');
      const seeAll = shelves.getByRole('link', { name: 'See all', exact: true });
      await expect(seeAll).toHaveAttribute('href', '/vela/collection/row-2?grid=1');
      await expect(shelves.getByText('1', { exact: true })).toBeVisible();
      await app.screenshot('collection-shelves');

      const square = shelves.getByTestId('title-title-2-6');
      await square.scrollIntoView();
      await expect.poll(() => browser.evaluate(() => {
        const image = document.querySelector<HTMLImageElement>('[data-testid="collection-shelves"] img[src*="/artwork/title-2-6?"]');
        const frame = image?.getBoundingClientRect();
        return !!frame && frame.width > 0 && Math.round(frame.width) === Math.round(frame.height);
      })).toBe(true);
      await seeAll.scrollIntoView();
      await app.screenshot('collection-see-all');
      await agent.act('Activate the See all link below the shelves on the collection page.');

      const grid = screen.getByTestId('collection-grid');
      await expect(grid.getByRole('heading', 'An evening elsewhere')).toBeVisible();
      await expect(shelves).toBeHidden();
      await expect(grid.getByTestId('title-title-2-10')).toBeVisible();
      await app.screenshot('collection-grid');
    } finally {
      await app.clearState();
    }
  });
});
