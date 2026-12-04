import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('plugin search keeps its query and results when returning from a title', async ({ agent, app, browser, screen }) => {
  await signInMockViewer(app, screen);
  await expect(screen.getByRole('link', 'Archive')).toBeVisible();
  await agent.act('Open the Archive section using the Archive navigation link.');
  const input = screen.getByTestId('param-q');
  const opener = screen.getByRole('button', 'The Long Orbit');
  const second = screen.getByRole('button', 'Orbit of Silence');
  await expect(input).toBeVisible();
  await expect(opener).toHaveCount(0);
  await input.fill('orbit');
  await expect(opener).toBeVisible();
  await expect(second).toBeVisible();
  await expect(screen.getByRole('button', 'The Last Observatory')).toHaveCount(0);

  const page = runningBrowserPage(new URL(await browser.url()).origin);
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 960, height: 540 }]) {
    await browser.setViewport(viewport);
    const searchField = page.getByTestId('param-q');
    const firstResult = page.getByRole('button', { name: 'The Long Orbit', exact: true });
    await searchField.focus();
    await searchField.press('ArrowDown');
    await expect.poll(() => firstResult.evaluate(node => node === document.activeElement)).toBe(true);
    await firstResult.press('ArrowUp');
    await expect.poll(() => searchField.evaluate(node => node === document.activeElement)).toBe(true);
  }

  await opener.tap();
  await expect(screen.getByTestId('detail-close')).toBeVisible();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/vela/title/title-1-4');
  await screen.getByTestId('detail-close').tap();
  await expect(opener).toBeVisible();
  await expect(second).toBeVisible();
  await expect.poll(() => page.getByTestId('param-q').inputValue()).toBe('orbit');
  await expect.poll(() => new URL(page.url()).pathname + new URL(page.url()).search).toBe('/vela/screen/archive?q=orbit');
});
