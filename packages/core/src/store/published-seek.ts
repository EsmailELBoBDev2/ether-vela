import type { PlaybackPlan, PlayerObservation, SessionCommand, SessionSnapshot, TimeRange } from '../wire';
import { VelaError } from '../adapter/errors';

type Seek = Extract<SessionCommand, { kind: 'seek' }>;
export type SeekPublication = { plan: PlaybackPlan; ranges: readonly TimeRange[] };

export function sameSeekMedia(a: PlaybackPlan | undefined, b: PlaybackPlan | null | undefined): boolean {
  return !!a && !!b && a.sessionId === b.sessionId && a.sourceGeneration === b.sourceGeneration &&
    a.seekGeneration === b.seekGeneration && a.selectedPathId === b.selectedPathId;
}

export function publicationOf(snapshot: SessionSnapshot): SeekPublication {
  return { plan: snapshot.plan, ranges: Array.isArray(snapshot.publishedRanges) ? snapshot.publishedRanges : [] };
}

export function publishedSeekCovers(publication: SeekPublication | undefined, plan: PlaybackPlan, seek: Seek): boolean {
  return plan.publishedSeek === true && !plan.live && !plan.catchUp &&
    seek.sourceGeneration === plan.sourceGeneration && seek.seekGeneration === plan.seekGeneration &&
    !!publication && sameSeekMedia(publication.plan, plan) && Number.isFinite(seek.positionSeconds) &&
    publication.ranges.some(range => range && Number.isFinite(range.startSeconds) && Number.isFinite(range.endSeconds) &&
      range.startSeconds >= 0 && range.startSeconds <= seek.positionSeconds && seek.positionSeconds < range.endSeconds);
}

export class PublishedSeekFence {
  position?: number;
  commandId?: number;
  landed = false;

  constructor(readonly plan: PlaybackPlan, readonly watermark: number) {}

  holds(observation: PlayerObservation, clampedSeekId?: number): boolean {
    if (observation.sourceGeneration !== this.plan.sourceGeneration ||
        observation.seekGeneration !== this.plan.seekGeneration ||
        observation.selectedPathId !== this.plan.selectedPathId) return true;
    if (observation.sequence <= this.watermark) return true;
    if (this.landed) return false;
    if (this.position === undefined) return true;
    if (observation.state === 'buffering' && !observation.error) {
      // Only a report at the broker-authorized destination can pass before a picture lands.
      return observation.positionSeconds !== this.position;
    }
    // The active player verified a settled clamp for this exact command. The sequence
    // and generation fences above still apply, and this ID never goes on the wire.
    if (clampedSeekId !== undefined && this.commandId === clampedSeekId &&
        (observation.state === 'playing' || observation.state === 'paused')) return false;
    return !observation.error && observation.state !== 'ended' &&
      Math.abs(observation.positionSeconds - this.position) >= 2;
  }
}

export function retainedMediaUnchanged(before: PlaybackPlan, after: PlaybackPlan): boolean {
  const oldPath = before.paths.find(path => path.id === before.selectedPathId);
  const newPath = after.paths.find(path => path.id === after.selectedPathId);
  return sameSeekMedia(before, after) && !!oldPath && !!newPath && oldPath.url === newPath.url &&
    oldPath.timelineOriginSeconds === newPath.timelineOriginSeconds;
}

export async function sendPublishedSeek(
  seek: Seek,
  fence: PublishedSeekFence,
  retained: (command: Seek) => Promise<PlaybackPlan>,
  ordinary: (command: Seek, stale?: VelaError) => Promise<PlaybackPlan>,
  newKey: () => string,
  stillWanted: () => boolean,
): Promise<{ plan: PlaybackPlan; reused: boolean }> {
  try {
    const plan = await retained({ ...seek, reusePublishedOutput: { throughObservationSequence: fence.watermark } });
    return { plan, reused: true };
  } catch (error) {
    if (!(error instanceof VelaError) || error.status !== 409 ||
        !['seek_range_unavailable', 'stale_generation'].includes(error.detail.code) || !stillWanted()) throw error;
    // The ordinary path owns the existing stale-generation retry and source checks.
    const plan = await ordinary({ ...seek, idempotencyKey: newKey() }, error.detail.code === 'stale_generation' ? error : undefined);
    return { plan, reused: false };
  }
}
