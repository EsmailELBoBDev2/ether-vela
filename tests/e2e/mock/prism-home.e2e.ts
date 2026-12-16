import { expect } from 'e2e';
import { test } from '@e2e-dev/web';
import { signInMockViewer } from './sign-in';

test('Prism keeps Home, Library and title details accessible through a form change', async ({ app, browser, screen }) => {
  await browser.setViewport({ width: 1280, height: 800 });
  await app.open('/vela/');
  await signInMockViewer(app, screen);
  await screen.getByTestId('profile-menu').press('Enter');
  await screen.getByTestId('skin-picker').press('Enter');
  await screen.getByRole('button', 'Prism').press('Enter');
  await browser.setViewport({ width: 390, height: 844 });
  await expect(screen.getByRole('heading', 'Continue Watching')).toBeVisible();
  const library = screen.getByTestId('nav-library');
  await library.press('Enter');
  await expect(screen.getByRole('link', 'Movies', { exact: true })).toBeVisible();
  await screen.getByRole('link', 'Movies', { exact: true }).press('Escape');
  await expect(library).toBeFocused();
  await browser.setViewport({ width: 1920, height: 1080 });
  await expect(library).toHaveCount(0);
  await screen.getByTestId('hero-more').first().press('Enter');
  await expect(screen.getByTestId('detail-close')).toBeVisible();
  await screen.getByTestId('detail-close').press('Enter');
  await expect(screen.getByTestId('hero-primary').first()).toBeVisible();
});
