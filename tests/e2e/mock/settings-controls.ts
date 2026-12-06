import { expect, type Screen } from 'e2e';

export const openSettings = async (screen: Screen) => {
  await screen.getByTestId('profile-menu').tap();
  await screen.getByTestId('profile-settings').tap();
  await expect(screen.getByRole('heading', 'Settings')).toBeVisible({ timeout: 30_000 });
};

export const leaveSettings = async (screen: Screen) => {
  await screen.getByTestId('settings-back').tap();
  await expect(screen.getByTestId('settings-screen')).toBeHidden();
};

export const choiceIn = (screen: Screen, group: string, label: string) =>
  screen.getByRole('radiogroup', group).getByRole('radio', label);
