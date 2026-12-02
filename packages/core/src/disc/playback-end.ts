import type { PlaybackPlan } from '../wire';

/** A rendition's metadata may temporarily only describe the part of the title it has received. */
export function discTitleDuration(plan: Pick<PlaybackPlan, 'durationSeconds'>, reported: number | null): number | null {
  const duration = plan.durationSeconds;
  return duration !== undefined && Number.isFinite(duration) && duration > 0 ? duration : reported;
}

// An engine can reach the end of a rendition or a truncated stream before it reaches the title's end.
export function discReachedEnd(
  plan: Pick<PlaybackPlan, 'sourceGeneration' | 'seekGeneration' | 'durationSeconds'>,
  sample: { sourceGeneration: number; seekGeneration: number },
  position: number,
): boolean {
  if (sample.sourceGeneration !== plan.sourceGeneration || sample.seekGeneration !== plan.seekGeneration
    || !Number.isFinite(position) || position < 0) return false;
  const duration = discTitleDuration(plan, null);
  // Some discs have no known title duration. In that case only the engine knows it reached EOF.
  return duration === null || Math.abs(duration - position) <= 2;
}
