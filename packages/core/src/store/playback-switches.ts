import type { PlaybackPlan } from '@vela/protocol';

type Route = Pick<PlaybackPlan, 'selectedVersionId' | 'playingVersionId' | 'selectedPathId'>;

/** Generations and media grants can change even when the broker chose the same route. */
export class PlaybackSwitches {
  private readonly attempts = new Set<string>();

  reset(): void {
    this.attempts.clear();
  }

  allow(kind: 'request' | 'plan' | 'reload', from: Route, to: Route, sessionId?: string): boolean {
    const fromRelease = from.playingVersionId ?? from.selectedVersionId;
    const toRelease = to.playingVersionId ?? to.selectedVersionId;
    const versionChanged = from.selectedVersionId !== to.selectedVersionId || fromRelease !== toRelease;
    if (kind === 'plan' && !versionChanged && from.selectedPathId === to.selectedPathId) return true;
    // Brokers can mint new path IDs on each release change. Those IDs cannot disguise a version cycle.
    const paths = kind === 'plan' && versionChanged ? [] : [from.selectedPathId, to.selectedPathId];
    const key = JSON.stringify([kind, sessionId, from.selectedVersionId, fromRelease, to.selectedVersionId, toRelease, ...paths]);
    if (this.attempts.has(key)) return false;
    this.attempts.add(key);
    return true;
  }
}
