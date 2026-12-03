import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';

// The lab's built-in showcase channel 1 (CHROMA 80) plays from the lab library, so a gate run never
// holds one of the real IPTV provider's connections (the lab mirrors production Live TV).
const channel = process.env.VELA_E2E_LIVE_CHANNEL ?? 'showcase-chroma-80';

describe('Live TV release gate', { session: 'lab-viewer' }, () => {
  test('the showcase channel stays playing for two minutes', async ({ app, screen }) => {
    await app.open('/vela/live');
    await expect(screen.getByRole('heading', 'Live TV')).toBeVisible({ timeout: 30_000 });
    await app.open(`/vela/watch/${channel}?kind=channel`);
    await expect(screen.getByRole('button', 'Close player')).toBeVisible({ timeout: 30_000 });
    await expect(screen.getByTestId('player-live-mark')).toBeVisible();

    await new Promise<void>(resolve => setTimeout(resolve, 120_000));
    await expect(screen.getByTestId('player-live-mark')).toBeVisible();
    await expect(screen.getByRole('button', 'Pause')).toBeVisible();
    await expect(screen.getByTestId('player-retrying')).toBeHidden();
    await expect(screen.getByTestId('player-status')).toBeHidden();
    await screen.getByTestId('player-stage-input').tap();
    await screen.getByRole('button', 'Close player').tap();
    await app.open('/vela/live');
    await expect(screen.getByRole('heading', 'Live TV')).toBeVisible({ timeout: 30_000 });
  });
});
