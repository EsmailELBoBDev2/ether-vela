import type { VelaState } from '@vela/core';

export const OWNER_FEATURE_POLL_MS = 60_000;

export function canPollOwnerFeatures(
  state: Pick<VelaState, 'auth' | 'playback' | 'disc' | 'previews'>,
  appState: string | null | undefined,
  playingLive: boolean,
): boolean {
  const { auth, playback, disc, previews } = state;
  return appState === 'active' && auth.phase === 'signed-in' && auth.serverKind === 'ether'
    && !playback.sessionId && playback.phase !== 'starting' && playback.phase !== 'preparing'
    && disc.status !== 'starting' && !disc.session && !previews.url && !playingLive;
}
