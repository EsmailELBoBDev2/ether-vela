import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';

test('keeps code sign-in available when the sign-in footer is too short', async ({ app, browser, screen }) => {
  await app.open('/vela/');
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const original = page.viewportSize();
  const code = screen.getByTestId('connect-quick');
  await expect(code).toBeVisible();
  try {
    await page.setViewportSize({ width: 650, height: 280 });
    await expect(screen.getByTestId('auth-choose-server')).toBeHidden();
    await expect(code).toBeVisible();
  } finally {
    if (original) await page.setViewportSize(original);
  }
});
