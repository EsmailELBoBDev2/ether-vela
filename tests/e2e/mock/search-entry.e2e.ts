import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('the header opens a separate Search page with its field focused', async ({ app, browser, screen }) => {
  await app.open('/vela/');
  await signInMockViewer(app, screen);
  const input = screen.getByRole('textbox', 'Search your library', { exact: true });
  const search = screen.getByRole('button', 'Search', { exact: true });

  await expect(screen.getByTestId('hero-primary')).toBeVisible();
  await expect(input).not.toBeVisible();
  await search.press('Enter');

  await expect(input).toBeFocused();
  expect(new URL(await browser.url()).pathname).toBe('/vela/search');
  await expect(screen.getByRole('heading', 'Search', { exact: true })).toBeVisible();
  await expect(screen.getByTestId('hero-primary')).not.toBeVisible();

  await app.open('/vela/');
  await expect(screen.getByTestId('hero-primary')).toBeVisible();
  await expect(input).not.toBeVisible();
});

test('the TV layout reaches header Search from Home with the D-pad', async ({ app, browser, screen }) => {
  await app.open('/vela/');
  const origin = new URL(await browser.url()).origin;
  const page = runningBrowserPage(origin);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addInitScript(() => {
    Object.assign(window, { __VELA_WEB_APP_HOST__: {
      name: 'LG webOS TV', pointer: true,
      tv: { tvFocus: 'none', tvFormFactor: true, tvKeyboard: false },
      externalAuthPopup: false, nativeVideoCodecs: ['hevc'], exit() {},
    } });
  });
  await page.reload();
  await screen.getByTestId('connect-address-open').tap();
  await screen.getByRole('textbox', 'Server address').fill(origin);
  await screen.getByTestId('connect-continue').tap();
  await screen.getByRole('button', 'Sign in with a username instead').tap();
  await screen.getByRole('textbox', 'Username').fill('demo');
  await screen.getByRole('textbox', 'Password').fill('vela');
  await screen.getByRole('button', 'Sign in').press('Enter');

  const hero = page.getByTestId('hero-primary');
  const search = page.getByRole('button', { name: 'Search', exact: true });
  const input = screen.getByRole('textbox', 'Search your library', { exact: true });
  await expect(screen.getByTestId('hero-primary')).toBeVisible({ timeout: 30_000 });
  await expect(input).not.toBeVisible();
  await hero.focus();
  await page.keyboard.press('ArrowUp');
  for (let i = 0; i < 14 && !(await search.evaluate(el => el === document.activeElement)); i++) {
    await page.keyboard.press('ArrowRight');
  }
  await expect(screen.getByRole('button', 'Search', { exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(input).toBeFocused();
});
