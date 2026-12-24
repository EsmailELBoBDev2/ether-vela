import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('the guide remembers its zoom and favourites filter across visits', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  await page.setViewportSize({ width: 1200, height: 800 });
  await app.open('/vela/live');
  const zoom = page.getByRole('tab', { name: '2 hours across' });
  await zoom.click();
  await expect.poll(() => zoom.getAttribute('aria-selected')).toBe('true');
  const favourites = page.getByRole('button', { name: 'Favourites', exact: true });
  await favourites.click();
  await expect.poll(() => favourites.getAttribute('aria-pressed')).toBe('true');

  if (process.env.VELA_E2E_SHOTS) await page.screenshot({ path: `${process.env.VELA_E2E_SHOTS}/guide-memory.png` });

  // A fresh load of the app.
  await app.open('/vela/');
  await app.open('/vela/live');
  await expect.poll(() => page.getByRole('tab', { name: '2 hours across' }).getAttribute('aria-selected')).toBe('true');
  await expect.poll(() => page.getByRole('button', { name: 'Favourites', exact: true }).getAttribute('aria-pressed')).toBe('true');

  // The defaults again leave nothing stored.
  await page.getByRole('tab', { name: '3 hours across' }).click();
  await page.getByRole('button', { name: 'Favourites', exact: true }).click();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('guide-views')).map(key => localStorage.getItem(key)).join())).toBe('{}');
});

test('a remembered filter that matches nothing shows every channel, also after a zoom change', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  await page.setViewportSize({ width: 1200, height: 800 });
  await app.open('/vela/live');
  await page.getByRole('button', { name: 'Favourites', exact: true }).click();
  const stored = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('guide-views')).map(key => localStorage.getItem(key)).join());
  await expect.poll(stored).toContain('favourites');
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage).filter(key => key.includes('guide-views'))) {
      localStorage.setItem(key, localStorage.getItem(key)!.replace('favourites', 'group:Gone'));
    }
  });
  try {
    await app.open('/vela/live');
    const zoom = page.getByRole('tab', { name: '2 hours across' });
    await expect.poll(() => zoom.getAttribute('aria-selected')).toBe('false');
    const empty = page.getByText('No channels match this filter.');
    expect(await empty.count()).toBe(0);
    await zoom.click();
    await expect.poll(() => zoom.getAttribute('aria-selected')).toBe('true');
    expect(await empty.count()).toBe(0);
  } finally {
    await page.evaluate(() => Object.keys(localStorage).filter(key => key.includes('guide-views')).forEach(key => localStorage.removeItem(key)));
  }
});
