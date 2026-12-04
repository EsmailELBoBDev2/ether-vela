import type { PlaybackPlan } from '@vela/protocol/types';
import type { Snapshot } from '@vela/player-api';
import { isAutomaticVersion } from '../versions';

type Plan = Pick<PlaybackPlan, 'sessionId' | 'sourceGeneration' | 'seekGeneration' | 'selectedVersionId' | 'playingVersionId' | 'sourceFailure' | 'positionSeconds' | 'versions'>;
type Sample = Pick<Snapshot, 'sessionId' | 'sourceGeneration' | 'seekGeneration' | 'seekTarget' | 'position' | 'state' | 'waiting'>;

export function versionSwitchOrigin(plan: Plan, sample: Sample | null, viewerPaused: boolean) {
  const current = sample?.sessionId === plan.sessionId && sample.sourceGeneration === plan.sourceGeneration
    && sample.seekGeneration === plan.seekGeneration ? sample : null;
  const selected = plan.versions?.find(version => version.id === plan.selectedVersionId);
  const playing = plan.versions?.find(version => version.id === plan.playingVersionId);
  // A selected Auto handle can resolve to any release. Older servers that omit
  // the playing field can only restore a selection they identify as explicit.
  const versionId = plan.playingVersionId && !(playing && isAutomaticVersion(playing)) ? plan.playingVersionId
    : plan.playingVersionId === undefined && selected && !isAutomaticVersion(selected) ? selected.id : undefined;
  return {
    sessionId: plan.sessionId,
    sourceGeneration: plan.sourceGeneration,
    seekGeneration: plan.seekGeneration,
    selectedVersionId: plan.selectedVersionId,
    versionId,
    position: current?.seekTarget ?? current?.position ?? plan.positionSeconds ?? 0,
    paused: viewerPaused || current?.state === 'paused',
  };
}

type Origin = ReturnType<typeof versionSwitchOrigin>;

/** Reopen the release we were watching if its stream stopped advancing during the switch. */
export function failedVersionSwitch(origin: Origin, plan: Plan | null, sample: Sample | null, viewerPaused = origin.paused, refusalCode?: string) {
  if (!plan || plan.sessionId !== origin.sessionId ||
      (!plan.sourceFailure && (plan.sourceGeneration !== origin.sourceGeneration || plan.selectedVersionId !== origin.selectedVersionId))) {
    return { kind: 'superseded' } as const;
  }

  const current = sample?.sessionId === plan.sessionId && sample.sourceGeneration === plan.sourceGeneration
    && sample.seekGeneration === plan.seekGeneration ? sample : null;
  const keptPlaying = refusalCode === 'version_unavailable' && !viewerPaused && current && current.position > origin.position;
  if ((refusalCode === 'feature_unavailable' || keptPlaying) && !plan.sourceFailure && current && !current.waiting
      && current.state === (viewerPaused ? 'paused' : 'playing')) {
    return { kind: 'keep' } as const;
  }

  // An error from a failed replacement can report a new source at zero. Only the
  // outgoing source can improve on the cursor captured before sending the request.
  const outgoing = current?.sourceGeneration === origin.sourceGeneration ? current : null;
  const moved = outgoing && (outgoing.seekGeneration !== origin.seekGeneration || outgoing.position >= origin.position);
  const position = outgoing?.seekTarget ?? (moved ? outgoing.position : origin.position);
  if (!origin.versionId) return { kind: 'unavailable', position } as const;
  return { kind: 'restart', position, versionId: origin.versionId, paused: viewerPaused } as const;
}
