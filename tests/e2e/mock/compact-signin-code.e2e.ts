import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';

test('keeps code sign-in available when the sign-in footer is too short', async ({ app, browser, screen }) => {
  await app.open('/vela/');
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const original = page.viewportSize();
  const code = screen.getByTestId('connect-quick');
  const button = page.getByTestId('connect-quick');
  await expect(code).toBeVisible();
  try {
    await page.setViewportSize({ width: 650, height: 280 });
    await expect(screen.getByTestId('auth-choose-server')).toBeHidden();
    await expect(code).toBeVisible();
    await expect(screen.getByTestId('server-identity')).toBeVisible();
    await button.waitFor();
    expect((await button.boundingBox())?.height).toBe(46);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(code).toBeVisible();
    await expect(screen.getByTestId('auth-choose-server')).toBeVisible();
    await expect(screen.getByTestId('server-plex')).toBeVisible();
    expect((await button.boundingBox())?.height).toBe(44);
  } finally {
    if (original) await page.setViewportSize(original);
  }
});
