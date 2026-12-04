import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';

test('signs in and restores the session on an insecure HTTP origin', async ({ app, browser }) => {
  await app.open('/vela/');
  const mockOrigin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(mockOrigin);
  const insecureOrigin = 'http://vela-insecure.test';
  // Keep the fixture listener private while the browser evaluates a non-loopback origin.
  await page.route(`${insecureOrigin}/**`, async route => {
    const requested = new URL(route.request().url());
    const headers = await route.request().allHeaders();
    // Playwright fulfills each response directly, without a cached entity to reuse for a 304.
    delete headers['if-none-match'];
    delete headers['if-modified-since'];
    const response = await route.fetch({ url: new URL(requested.pathname + requested.search, mockOrigin).href, headers, maxRedirects: 0 });
    await route.fulfill({ response });
  });
  try {
    await page.goto(insecureOrigin + '/vela/');
    expect(await page.evaluate(() => ({
      secure: window.isSecureContext,
      serviceWorker: typeof navigator.serviceWorker,
      uuid: typeof crypto.randomUUID,
      subtle: typeof crypto.subtle,
    }))).toEqual({ secure: false, serviceWorker: 'undefined', uuid: 'undefined', subtle: 'undefined' });
    await page.getByTestId('vela-launch').waitFor({ state: 'hidden' });
    const username = page.getByTestId('connect-username');
    const useUsername = page.getByText('Sign in with a username instead', { exact: true });
    await username.or(useUsername).first().waitFor();
    if (await useUsername.isVisible()) await useUsername.click();
    await username.fill('demo');
    await page.getByTestId('connect-password').fill('vela');
    await page.getByTestId('connect-sign-in').click();
    const home = page.getByRole('link', { name: 'Home', exact: true });
    await home.waitFor();
    await page.reload();
    await page.getByTestId('vela-launch').waitFor({ state: 'hidden' });
    await home.waitFor();
    expect(new URL(page.url()).origin).toBe(insecureOrigin);
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});
