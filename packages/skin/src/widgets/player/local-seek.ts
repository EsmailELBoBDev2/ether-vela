import type { PlaybackPlan, Snapshot } from '@vela/player-api';

type Plan = Pick<PlaybackPlan, 'sessionId' | 'sourceGeneration' | 'seekGeneration' | 'selectedPathId' | 'live' | 'catchUp'>;
type Facts = Pick<Snapshot, 'sessionId' | 'sourceGeneration' | 'seekGeneration' | 'sourceId' | 'state' | 'waiting' | 'seekTarget' | 'localSeekRanges'>;

export function canSeekLocally(plan: Plan, facts: Facts | null, target: number): boolean {
  if (!facts || plan.live || plan.catchUp || !Number.isFinite(target) || target < 0 ||
      facts.sessionId !== plan.sessionId || facts.sourceGeneration !== plan.sourceGeneration ||
      facts.seekGeneration !== plan.seekGeneration || facts.sourceId !== plan.selectedPathId ||
      facts.waiting || facts.seekTarget !== null || (facts.state !== 'playing' && facts.state !== 'paused')) return false;
  return facts.localSeekRanges?.some(({ start, end }) =>
    Number.isFinite(start) && Number.isFinite(end) && start <= target && target < end) ?? false;
}
