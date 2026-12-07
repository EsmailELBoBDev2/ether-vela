import { describe, test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

describe('More destinations', () => {
  test('opening More over a Listen library focuses the first row and Escape returns to More', async ({ app, browser, screen }) => {
    await signInMockViewer(app, screen);
    await browser.setViewport({ width: 1280, height: 800 });
    await app.open('/vela/library/audiobooks');
    const page = runningBrowserPage(new URL(await browser.url()).origin);
    const trigger = page.getByTestId('nav-more');
    await trigger.press('Enter');
    const first = page.locator('#vela-more-menu [data-testid^="nav-more-"]').first();
    await first.waitFor({ state: 'visible' });
    await expect.poll(() => first.evaluate(row => row === document.activeElement)).toBe(true);
    await app.screenshot('more-focus-over-audiobooks');
    await first.press('Escape');
    await first.waitFor({ state: 'hidden' });
    await expect.poll(() => trigger.evaluate(row => row === document.activeElement)).toBe(true);
  });
});
