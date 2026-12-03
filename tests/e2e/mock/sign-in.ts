import { expect, type App, type Screen } from 'e2e';

export async function signInMockViewer(app: App, screen: Screen) {
  await app.clearState();
  const username = screen.getByRole('textbox', 'Username');
  await expect(username).toBeVisible({ timeout: 30_000 });
  await username.fill('demo');
  await screen.getByRole('textbox', 'Password').fill('vela');
  await screen.getByRole('button', 'Sign in').press('Enter');
  await expect(screen.getByRole('navigation')).toBeVisible({ timeout: 30_000 });
  await expect(screen.getByRole('link', 'Home')).toBeVisible();
}
