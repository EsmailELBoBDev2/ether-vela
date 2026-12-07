import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { runningBrowserPage } from '../muted-browser';
import { signInMockViewer } from './sign-in';

test('Home restores Next Up when the overlapping show leaves Continue Watching', async ({ app, browser, screen }) => {
  const fixture = (enabled: boolean) => browser.evaluate(async value => (await fetch('/__admin/faults', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ overlappingHomeProgress: value }),
  })).status, enabled);
  const resumePath = '/vela/title/episode-1-2';
  const nextShelf = screen.getByRole('heading', { name: 'Next Up', exact: true });
  await app.open('/vela/');
  expect(await fixture(true)).toBe(200);

  try {
    await signInMockViewer(app, screen);
    const page = runningBrowserPage(await browser.evaluate(() => location.origin));
    const shelfCard = (heading: string, id: string) => page.getByRole('heading', { name: heading, exact: true })
      .locator('xpath=ancestor::*[.//a[contains(@href, "/vela/title/")]][1]')
      .getByTestId(`title-${id}`);
    const resume = shelfCard('Continue Watching', 'episode-1-2');
    const next = shelfCard('Next Up', 'episode-2-3');
    await expect(screen.getByRole('heading', 'Continue Watching')).toBeVisible();
    await expect.poll(() => resume.isVisible()).toBe(true);
    await expect(nextShelf).toHaveCount(0);
    await resume.scrollIntoViewIfNeeded();
    await app.screenshot('home-overlap-hidden');

    await app.open('/vela/title/show-meridian');
    const play = screen.getByRole('link', { name: 'Play S2 · E3', exact: true });
    await expect(play).toBeVisible();
    await expect(play).toHaveAttribute('href', '/vela/watch/episode-2-3');
    await app.screenshot('home-overlap-show-action');
    await screen.getByTestId('detail-close').tap();

    await resume.click({ button: 'right' });
    await screen.getByRole('menuitem', 'Mark watched').tap();
    await expect(nextShelf).toBeVisible();
    await expect.poll(() => resume.count()).toBe(0);
    await expect.poll(() => next.isVisible()).toBe(true);
    await next.scrollIntoViewIfNeeded();
    await app.screenshot('home-overlap-restored');
  } finally {
    try {
      await app.open(resumePath);
      const watched = screen.getByRole('button', { name: 'Mark unwatched', exact: true });
      await expect(screen.getByTestId('detail-watch-played')).toBeEnabled();
      if (await watched.isVisible()) await watched.tap();
      await expect(screen.getByRole('button', { name: 'Mark watched', exact: true })).toBeVisible();
    } finally {
      expect(await fixture(false)).toBe(200);
    }
  }
});
