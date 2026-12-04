import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

describe('Unavailable interactive plugin apps', () => {
  test('a title explains when its app cannot run on the host and closes back to the plugin screen', async ({ app, browser, screen }) => {
    await app.open('/vela/');
    const origin = new URL(await browser.url()).origin;
    const fixture = new URL('/__admin/counter', origin);
    expect((await fetch(fixture, { method: 'POST' })).status).toBe(204);
    try {
      await signInMockViewer(app, screen);
      const page = runningBrowserPage(origin);
      await page.addInitScript(() => {
        // The player host requires iframe sandbox support to launch an app.
        Reflect.deleteProperty(HTMLIFrameElement.prototype, 'sandbox');
      });
      await app.open('/vela/screen/counter');
      await screen.getByRole('button', 'Open counter title').tap();
      await expect(screen.getByTestId('detail-client-launch-unavailable')).toHaveText(
        'This app can’t run on this device. Use a phone, tablet, computer or Android TV.',
      );
      await expect(screen.getByTestId('detail-play')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect.poll(async () => new URL(await browser.url()).pathname).toBe('/vela/screen/counter');
      await expect(screen.getByRole('button', 'Open counter title')).toBeVisible();
    } finally {
      await fetch(fixture, { method: 'DELETE' });
    }
  });
});
