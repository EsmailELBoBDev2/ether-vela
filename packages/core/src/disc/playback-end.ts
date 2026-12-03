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

/** A disc feature's Stop or end report sends what was asked. Only a retry after a failed send takes the
 * player's latest state: a feature that has reached its end by then reports `ended`. */
export function discTerminalReport(
  requested: { sessionId: string; event: 'ended' | 'stopped'; position: number },
  retrying: boolean,
  snapshot: { sessionId: string | null; state: string; position: number } | null,
): { event: 'ended' | 'stopped'; position: number } {
  if (retrying && snapshot?.sessionId === requested.sessionId && snapshot.state === 'ended') return { event: 'ended', position: snapshot.position };
  return { event: requested.event, position: requested.position };
}
