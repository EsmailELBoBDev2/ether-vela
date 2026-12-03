import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

describe('Viewer Calendar', () => {
  test('shows Month and Week, filters picks, and opens the episode’s series', async ({ app, browser, screen }) => {
    await browser.setViewport({ width: 1440, height: 900 });
    await signInMockViewer(app, screen);
    await screen.getByRole('link', 'Calendar').tap();
    const article = screen.getByTestId('calendar');
    await expect(article).toBeVisible();
    const event = screen.getByTestId('calendar-event-release:episode-1-3');
    const origin = await browser.evaluate(() => location.origin);
    const page = runningBrowserPage(origin);
    const capture = async (name: string) => {
      const directory = process.env.VELA_CALENDAR_SCREENSHOTS;
      if (!directory) return;
      if (name === 'title') await page.waitForTimeout(800);
      await page.screenshot({ animations: 'disabled', path: `${directory}/${page.context().browser()?.browserType().name()}-${name}.png` });
    };
    const flags = `${origin}/__admin/calendar`;
    const previous = await (await fetch(flags)).json();
    const set = (change: unknown) => fetch(flags, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change),
    });
    try {
      await expect(event).toBeVisible();
      await capture('month');
      await screen.getByRole('button', 'Week').tap();
      await expect(event).toBeVisible();
      await capture('week');
      const weekPeriod = await browser.evaluate(() => document.querySelector('[data-testid="calendar-period"]')?.textContent);
      expect(weekPeriod).toContain(' – ');
      await screen.getByRole('button', 'Next period').tap();
      await expect(event).not.toBeVisible();
      await screen.getByRole('button', 'Today').tap();
      await expect(event).toBeVisible();

      await set({ calendarEmptyPicks: true });
      await screen.getByRole('button', 'Picks').tap();
      await expect(screen.getByText('No picks for these dates yet. Check All for releases from your list.')).toBeVisible();
      await screen.getByRole('button', 'My shows').tap();
      await expect(event).toBeVisible();
      await event.tap();
      await expect.poll(() => browser.evaluate(() => new URL(location.href).pathname)).toBe('/vela/title/show-meridian');
      await expect(screen.getByTestId('detail-frame')).toBeVisible();
      await expect.poll(() => browser.evaluate(() => document.title)).toBe('Meridian Station – Demo Server');
      await capture('title');

      await browser.setViewport({ width: 390, height: 844 });
      await app.open('/vela/calendar');
      await expect(event).toBeVisible();
      await capture('phone-week');
      await screen.getByRole('button', 'Month').tap();
      await expect(event).toBeVisible();
      await capture('phone-month');
      await screen.getByRole('button', 'Week').tap();
      await browser.setViewport({ width: 1440, height: 900 });

      await app.open('/vela/calendar');
      await expect(screen.getByRole('button', 'Week')).toBeVisible();
      await expect(screen.getByTestId('calendar-period')).toHaveText(weekPeriod!);

      await set({ calendarDisabled: true });
      await expect.poll(() => browser.evaluate(() => location.pathname), { timeout: 35_000 }).toBe('/vela/');
      await expect(screen.getByRole('link', 'Calendar')).not.toBeVisible();
      await set({ calendarDisabled: false });
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(screen.getByRole('link', 'Calendar')).toBeVisible({ timeout: 35_000 });
    } finally {
      await set(previous);
      await app.clearState();
    }
  });
});
