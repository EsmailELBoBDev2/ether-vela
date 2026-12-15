import type { Snapshot } from '@vela/player-api';

/** A remembered channel is only a startup destination if its first picture or audio arrives. */
export function liveLaunchOutcome(tile: {
  fullscreen: boolean;
  presented?: boolean;
  failure: unknown;
} | null, playerFailure: Snapshot['failure']): 'waiting' | 'playing' | 'guide' {
  if (!tile?.fullscreen) return 'waiting';
  if (tile.presented) return 'playing';
  return tile.failure || (playerFailure && !playerFailure.recoverable) ? 'guide' : 'waiting';
}
