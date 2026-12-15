import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { runningBrowserPage } from '../muted-browser';
import { waitForLaunchDismissal } from './launch-controls';
import { signInMockViewer } from './sign-in';

test('a director credit opens their filmography', async ({ app, browser, screen }) => {
  await signInMockViewer(app, screen);
  await app.open('/vela/title/title-1-1');
  await waitForLaunchDismissal(screen);
  const page = runningBrowserPage(new URL(await browser.url()).origin);
  const director = page.getByRole('link', { name: 'Lena Ortiz', exact: true });
  await director.scrollIntoViewIfNeeded();
  await expect(screen.getByText('Director', { exact: true })).toBeVisible();
  const [profile, titles] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/vela/v0/people/person-lena-ortiz'),
    page.waitForResponse(response => new URL(response.url()).pathname === '/vela/v0/people/person-lena-ortiz/titles'),
    director.click(),
  ]);
  await expect(screen.getByRole('heading', 'Lena Ortiz')).toBeVisible();
  await expect(screen.getByText('Directing', { exact: true })).toBeVisible();
  expect((await profile.json()).roles).toEqual(['Directing']);
  expect((await titles.json()).items.map((entry: { title: { id: string }; role: string }) => [entry.title.id, entry.role]))
    .toEqual([['title-1-1', 'Director'], ['title-1-2', 'Director']]);
  await expect(screen.getByTestId('title-title-1-1')).toBeVisible();
  await expect(screen.getByTestId('title-title-1-2')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/vela/title/title-1-1');
  const [writer] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/vela/v0/people/person-emil-park'),
    page.getByRole('link', { name: 'Emil Park', exact: true }).click(),
  ]);
  await expect(screen.getByRole('heading', 'Emil Park')).toBeVisible();
  await expect(screen.getByText('Writing', { exact: true })).toBeVisible();
  expect((await writer.json()).roles).toEqual(['Writing']);
});
