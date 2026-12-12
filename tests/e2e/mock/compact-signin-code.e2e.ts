import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';

for (const codeOnly of [false, true]) {
  const name = codeOnly ? 'code only' : 'Plex and code';
  test(`keeps the right primary action at 650×280 with ${name}`, async ({ app, browser, screen }) => {
    await app.open('/vela/');
    const page = runningBrowserPage(new URL(await browser.url()).origin);
    await page.setViewportSize({ width: 650, height: 280 });
    if (codeOnly) {
      await page.route('**/vela/v0/capabilities', async route => {
        const headers = await route.request().allHeaders();
        delete headers['if-none-match'];
        const response = await route.fetch({ headers });
        const capabilities = await response.json();
        capabilities.plexAccountSignIn = false;
        capabilities.features.passwordSignIn.available = false;
        await route.fulfill({ response, json: capabilities });
      });
      await page.reload();
    }
    const code = screen.getByTestId('connect-quick');
    const plex = screen.getByTestId('server-plex');
    await expect(screen.getByTestId('auth-choose-server')).toBeHidden();
    await expect(screen.getByTestId('server-identity')).toBeVisible();
    await expect(code).toBeVisible();
    if (codeOnly) {
      await expect(plex).toBeHidden();
    } else {
      await expect(plex).toBeVisible();
      expect((await page.getByTestId('server-plex').boundingBox())?.height).toBe(46);
    }
    expect((await page.getByTestId('connect-quick').boundingBox())?.height).toBe(codeOnly ? 46 : 44);
  });
}
