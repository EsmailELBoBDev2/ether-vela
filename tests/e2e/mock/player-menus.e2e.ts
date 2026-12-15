import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';
import { waitForVideoPlayback } from './player-ready';

const commentary = 'Spanish commentary with the director, cinematographer and original cast';

for (const [width, height] of [[400, 844], [360, 740], [390, 844], [844, 390], [1440, 900]] as const) {
  test(`player menu navigation and wrapping at ${width} by ${height}`, async ({ app, browser, screen }) => {
    await signInMockViewer(app, screen);
    const page = runningBrowserPage(new URL(await browser.url()).origin);
    const watch = '/__admin/download-watch/title-1-1';
    const saved = await page.evaluate(async path => (await fetch(path)).json(), watch);
    await page.setViewportSize({ width, height });
    const menu = page.getByTestId('player-menu');
    const more = page.getByTestId('player-more-button');
    const preferences = page.getByTestId('player-preferences-button');
    const back = page.getByTestId('player-menu-back');
    const compact = width <= 400;
    try {
      await app.open('/vela/watch/title-1-1?positionSeconds=30');
      await waitForVideoPlayback(browser, screen);
      await page.mouse.move(100, 120);
      await page.getByTestId('player-toggle').click();
      await more.click();
      await expect(screen.getByTestId('player-menu')).toHaveAttribute('aria-label', 'More');
      const buttons = menu.getByRole('button');
      expect(await buttons.first().getAttribute('data-testid')).toBe(compact ? 'player-audio-button' : 'player-preferences-button');
      expect(await buttons.last().getAttribute('data-testid')).toBe('player-preferences-button');
      if (!compact) expect(await buttons.count()).toBe(1);
      await app.screenshot(`menus-${width}-more`);
      await preferences.click();
      await back.waitFor();
      if (width === 844) {
        expect(await menu.getByRole('radiogroup').nth(1).evaluate(row =>
          row.getBoundingClientRect().bottom <= row.closest('[role="menu"]')!.getBoundingClientRect().bottom)).toBe(true);
      }
      expect(await buttons.first().getAttribute('aria-label')).toBe('Back');
      expect(await menu.getByRole('radiogroup').count()).toBe(11);
      await app.screenshot(`menus-${width}-preferences`);
      await menu.getByRole('radiogroup').last().scrollIntoViewIfNeeded();
      await app.screenshot(`menus-${width}-steps`);
      await page.keyboard.press('Escape');
      await expect(screen.getByTestId('player-preferences-button')).toBeFocused();
      await expect.poll(() => preferences.evaluate(el => getComputedStyle(el).outlineWidth)).toBe('3px');
      await expect.poll(() => preferences.evaluate(row => {
        const bounds = row.getBoundingClientRect();
        const panel = row.closest('[role="menu"]')!.getBoundingClientRect();
        return bounds.top >= panel.top && bounds.bottom <= panel.bottom;
      })).toBe(true);
      if (compact) await app.screenshot(`menus-${width}-return`);
      await page.keyboard.press('Escape');
      await expect(screen.getByTestId('player-more-button')).toBeFocused();
      for (const choice of ['audio', 'quality']) {
        if (compact) await more.click();
        const id = 'player-' + choice + '-button';
        await page.getByTestId(id).click();
        await expect(screen.getByTestId('player-menu')).toHaveAttribute('aria-label', choice === 'audio' ? 'Audio' : 'Quality');
        expect(await back.count()).toBe(compact ? 1 : 0);
        expect(await menu.getByRole('radiogroup').count()).toBe(0);
        await app.screenshot(`menus-${width}-${choice}`);
        if (choice === 'audio') {
          const label = menu.getByText(commentary, { exact: true });
          expect(await label.evaluate(node => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight
            && node.getBoundingClientRect().height > parseFloat(getComputedStyle(node).fontSize) * 1.5)).toBe(true);
        } else {
          expect(await menu.getByRole('radio', { name: /^4K Dolby Vision Remux/ }).count()).toBe(1);
          const original = menu.getByRole('radio', { name: /^Original quality/ });
          expect(await original.count()).toBe(1);
          await original.scrollIntoViewIfNeeded();
          await app.screenshot(`menus-${width}-conversion`);
          expect(await menu.getByTestId('player-info-toggle').count()).toBe(0);
        }
        if (compact) {
          await back.click();
          await expect(screen.getByTestId(id)).toBeFocused();
          expect(await page.getByTestId(id).evaluate(el => getComputedStyle(el).outlineWidth)).toBe('0px');
        }
        await page.keyboard.press('Escape');
        await expect(screen.getByTestId(compact ? 'player-more-button' : id)).toBeFocused();
      }
      if (compact) await more.click();
      await page.getByTestId('player-chapters-button').click();
      await expect(screen.getByTestId('player-chapters')).toBeVisible();
      expect(await menu.count()).toBe(compact ? 1 : 0);
      await page.keyboard.press('Escape');
      await expect(screen.getByTestId('player-chapters-button')).toBeFocused();
      if (!compact) await more.click();
      await preferences.click();
      await back.waitFor();
      await page.mouse.click(80, 120);
      await expect(screen.getByTestId('player-menu')).toHaveCount(0);
    } finally {
      await app.open('/vela/');
      expect(await page.evaluate(async ({ watch, saved }) => (await fetch(watch, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(saved),
      })).status, { watch, saved })).toBe(200);
    }
  });
}
