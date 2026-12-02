import type { PlaybackPlan } from '../wire';

// An engine can reach the end of a rendition or a truncated stream before it reaches the title's end.
export function discReachedEnd(
  plan: Pick<PlaybackPlan, 'sourceGeneration' | 'seekGeneration' | 'durationSeconds'>,
  sample: { sourceGeneration: number; seekGeneration: number },
  position: number,
): boolean {
  if (sample.sourceGeneration !== plan.sourceGeneration || sample.seekGeneration !== plan.seekGeneration
    || !Number.isFinite(position) || position < 0) return false;
  const duration = plan.durationSeconds;
  // Some discs have no known title duration. In that case only the engine knows it reached EOF.
  return duration === undefined || !Number.isFinite(duration) || duration <= 0 || Math.abs(duration - position) <= 2;
}
