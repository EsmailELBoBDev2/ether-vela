import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

describe('Season posters', () => {
  for (const width of [1366, 390]) {
    test(`opens season two and restores its poster focus at ${width}px`, async ({ app, browser, screen }) => {
      await signInMockViewer(app, screen);
      await browser.setViewport({ width, height: 844 });
      await app.open('/vela/title/show-meridian');
      const page = runningBrowserPage(await browser.evaluate(() => location.origin));
      const settled = () => page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        const animations = document.getAnimations().filter(animation =>
          animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime));
        await Promise.allSettled(animations.map(animation => animation.finished));
      });
      const focused = () => browser.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      const first = screen.getByTestId('season-season-meridian-1');
      const second = screen.getByTestId('season-season-meridian-2');
      await expect(screen.getByRole('heading', 'Seasons', { exact: true })).toBeVisible();
      await expect(first).toBeVisible();
      await expect(screen.getByText(/^2025\s·\s24 episodes$/)).toBeVisible();
      await expect(screen.getByText(/^2026\s·\s24 episodes$/)).toBeVisible();
      await expect(screen.getByTestId('episode-episode-1-1')).toHaveCount(0);
      await settled();
      await page.mouse.move(width / 2, 680);
      await page.mouse.wheel(0, 470);
      const shelfInFrame = () => page.getByTestId('season-shelf').evaluate(shelf => {
        const frame = shelf.closest('[data-testid="detail-frame"]')!.getBoundingClientRect();
        const bounds = shelf.getBoundingClientRect();
        return bounds.top > frame.top && bounds.bottom <= frame.bottom;
      });
      await expect.poll(shelfInFrame).toBe(true);
      await second.focus();
      await expect.poll(focused).toBe('season-season-meridian-2');
      await settled();
      await app.screenshot(`show-season-shelf-${width}`);
      await second.press('Enter');
      await expect(screen.getByRole('heading', 'Season 2', { exact: true })).toBeVisible();
      const season = page.locator('[id="title-scroll-season-meridian-2"]');
      expect(await season.getByTestId('detail-summary-text').textContent()).toBe('The team follows the signal across the island.');
      await expect(screen.getByTestId('episode-episode-2-1')).toBeVisible();
      await expect(screen.getByTestId('episode-episode-1-1')).toHaveCount(0);
      await settled();
      await app.screenshot(`season-page-${width}`);
      await page.keyboard.press('Escape');
      await expect(second).toBeVisible();
      await expect.poll(focused).toBe('season-season-meridian-2');
      await expect.poll(shelfInFrame).toBe(true);
      await settled();
      await app.screenshot(`show-season-focus-restored-${width}`);
    });
  }

  test('lists episodes on a single-season show', async ({ app, screen }) => {
    await signInMockViewer(app, screen);
    await app.open('/vela/title/show-single-season');
    await expect(screen.getByTestId('episode-episode-single')).toBeVisible();
    await expect(screen.getByTestId('season-shelf')).toHaveCount(0);
  });
});
