import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('a searchable plugin level tab keeps its query and filtered results on Back', async ({ app, browser, screen }) => {
  await app.open('/vela/');
  const fixture = new URL('/__admin/plugin-library-search', await browser.url());
  expect((await fetch(fixture, { method: 'POST' })).status).toBe(204);
  try {
    await signInMockViewer(app, screen);
    await app.open('/vela/library/games-fixture');
    const input = screen.getByRole('textbox', 'Search this library').first();
    await expect(input).toBeVisible();
    await screen.getByRole('tab', 'Platforms').first().tap();
    await expect(screen.getByTestId('title-orbit-system').first()).toBeVisible();
    await expect(input).toBeVisible();
    const games = screen.getByRole('tab', 'Games', { exact: true }).first();
    await games.tap();
    await expect(games).toHaveAttribute('aria-selected', 'true');
    await expect(input).toBeVisible();
    await expect(screen.getByTestId('title-title-1-1').first()).toBeVisible();
    const page = runningBrowserPage(new URL(await browser.url()).origin);
    // Move focus off the tab before typing into the Games search field.
    await page.getByRole('textbox', { name: 'Search this library', exact: true }).first().click();
    await expect(input).toBeFocused();
    const searchResponse = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/vela/v0/libraries/games-fixture/items' &&
        url.searchParams.get('tab') === 'games' && url.searchParams.get('query') === 'orbit' && response.ok();
    });
    await Promise.all([searchResponse, page.keyboard.type('orbit')]);
    await expect(input).toHaveValue('orbit');

    const first = screen.getByTestId('title-title-1-4').first();
    const second = screen.getByTestId('title-title-1-13').first();
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await expect(screen.getByTestId('title-title-1-1').first()).toHaveCount(0);
    await expect(screen.getByTestId('title-orbit-system').first()).toHaveCount(0);
    for (const [size, width, height] of [
      ['desktop-1440x900', 1440, 900], ['tv-1920x1080', 1920, 1080],
      ['compact-960x540', 960, 540], ['phone-390x844', 390, 844],
    ] as const) {
      await browser.setViewport({ width, height });
      await expect(input).toBeVisible();
      await expect(input).toHaveValue('orbit');
      await expect(first).toBeVisible();
      await app.screenshot(size);
    }

    await first.tap();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/vela/title/title-1-4');
    await screen.getByTestId('detail-close').first().tap();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/vela/library/games-fixture');
    await expect(input).toHaveValue('orbit');
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
  } finally {
    expect((await fetch(fixture, { method: 'DELETE' })).status).toBe(204);
  }
});
