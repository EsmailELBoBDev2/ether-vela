import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

describe('Interactive plugin apps', () => {
  test('a counter receives controller input and a companion signal through the shared host', async ({ app, browser, screen }) => {
    await app.open('/vela/');
    const origin = new URL(await browser.url()).origin;
    const fixture = new URL('/__admin/counter', origin);
    expect((await fetch(fixture, { method: 'POST' })).status).toBe(204);
    try {
      await signInMockViewer(app, screen);
      const page = runningBrowserPage(origin);
      await app.open('/vela/title/mock-interactive-counter');
      const play = screen.getByTestId('detail-play');
      await expect(play).toHaveAttribute('href', '/vela/play/app/mock-interactive-counter');
      await page.clock.install();
      await play.tap();
      const menu = screen.getByRole('button', 'App menu');
      await expect(menu).toBeVisible({ timeout: 30_000 });
      await page.clock.fastForward(25_000);
      await expect(screen.getByTestId('interactive-status')).toHaveCount(0);
      const frame = page.getByTestId('interactive-display-frame').contentFrame();
      const total = frame.locator('#total');
      expect(await total.textContent()).toBe('0');
      await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
      await page.keyboard.press('Space');
      await expect.poll(() => total.textContent()).toBe('1');
      const panel = screen.getByTestId('interactive-menu');
      await page.keyboard.press('Escape');
      await expect(panel).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
      await menu.tap();
      await screen.getByRole('button', 'Pause').tap();
      await expect.poll(() => frame.locator('#mode').textContent()).toBe('Paused');
      await screen.getByRole('button', 'Reset counter').tap();
      await expect(screen.getByTestId('interactive-status')).toHaveText('Counter reset.');
      await expect.poll(() => total.textContent()).toBe('0');
      await screen.getByRole('button', 'Resume').tap();
      await screen.getByRole('button', 'Companions').tap();
      await screen.getByRole('button', 'Pair companion 2').tap();
      const link = page.getByText(/^http:\/\/.*\/vela\/v0\/companion\//).first();
      const url = await link.textContent({ timeout: 10_000 });
      expect(url?.startsWith(origin + '/vela/v0/companion/')).toBe(true);
      const companion = await page.context().newPage();
      try {
        await companion.goto(url!);
        await companion.getByRole('button', { name: 'Increment' }).click();
        await expect.poll(() => companion.locator('#status').textContent()).toBe('Sent');
      } finally {
        await companion.close();
      }
      await page.bringToFront();
      if (await page.getByRole("button", { name: "Resume", exact: true }).isVisible()) await screen.getByRole("button", "Resume").tap();
      await expect.poll(() => total.textContent()).toBe('1');
      await screen.getByRole('button', 'Quit app').tap();
      await expect(play).toBeVisible();
    } finally {
      await fetch(fixture, { method: 'DELETE' });
    }
  });
});
