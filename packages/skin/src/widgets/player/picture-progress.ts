import type { Snapshot } from '@vela/player-api';

// Reports can repeat a clock sample between advances. Give the next one time to arrive.
export const PICTURE_PROGRESS_MS = 2_000;

export function pictureProgress(
  previous: Snapshot | null,
  current: Snapshot | null,
  lastAdvance: number,
  now: number,
): number {
  if (!current || current.videoPresented !== true || current.seekTarget != null ||
      (current.state !== 'playing' && current.state !== 'buffering') ||
      !previous || previous.seekTarget != null || previous.sessionId !== current.sessionId ||
      previous.sourceGeneration !== current.sourceGeneration || previous.seekGeneration !== current.seekGeneration) {
    return -Infinity;
  }
  return current.position > previous.position ? now : lastAdvance;
}
