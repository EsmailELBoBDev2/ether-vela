import { randomId } from '../../protocol/id';
import type { PlaybackPlan } from '../../wire';
import type { TracksCommand } from './track-pick';

const localPrefix = 'local-';

export function offlinePlaybackSessionId(titleId: string): string {
  return `${localPrefix}${titleId}-${randomId()}`;
}

export function isOfflinePlayback(sessionId: string | undefined): boolean {
  return sessionId?.startsWith(localPrefix) === true;
}

export function offlineTrackPlan(plan: PlaybackPlan, command: TracksCommand): PlaybackPlan {
  const { audioTrackId, subtitleTrackId } = command;
  return {
    ...plan,
    revision: plan.revision + 1,
    ...(plan.audioTracks.some(track => track.id === audioTrackId) ? { selectedAudioTrackId: audioTrackId } : {}),
    ...(subtitleTrackId === null || plan.subtitleTracks.some(track => track.id === subtitleTrackId) ? { selectedSubtitleTrackId: subtitleTrackId } : {}),
  };
}

export function offlineCheckpoint(
  sessionId: string, plan: PlaybackPlan | null, last: { sessionId: string; ended: boolean } | undefined, observedAt?: string,
) {
  if (!isOfflinePlayback(sessionId) || !plan?.titleId || last?.sessionId !== sessionId) return;
  return { titleId: plan.titleId, durationSeconds: plan.durationSeconds, completed: last.ended, observedAt };
}
