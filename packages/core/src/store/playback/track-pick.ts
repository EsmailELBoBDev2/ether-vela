import type * as V from '../../wire';
import type { CommandOrigin } from '../command-failure';

/** What a track command was sent on: the session, its source generation, version (not one the plan shows unavailable) and file
 * (track-match.ts `fileOf`), the versions taken in by then, the plan and the tracks it asked for. */
export interface SentOn {
  sessionId: string;
  sourceGeneration: number | undefined;
  version: string | undefined;
  file: string | undefined;
  versions: number;
  plan: V.PlaybackPlan | undefined;
  tracks: TracksCommand | undefined;
}

export type TracksCommand = Extract<V.SessionCommand, { kind: 'tracks' }>;

/** What each kind showed before a track command: the choice then, what the plan showed and (subtitles) what the player last reported,
 * on the source generation it was sent from; and whether the player has reported the command's choice of a kind since. */
export interface Before {
  audio: (string | undefined)[];
  subtitle: (string | null | undefined)[];
  sourceGeneration: number | undefined;
  reported: Record<TrackKind, boolean>;
}

/** A selection the player showed, on the source generation it showed it on. */
interface Shown {
  id: string | null;
  sourceGeneration: number;
}

type TrackKind = 'audio' | 'subtitle';
type TrackEvidence<T> = Partial<Record<TrackKind, T>>;

type PickLifecycle =
  | { phase: 'waiting-for-session' }
  | { phase: 'awaiting-reply' }
  | { phase: 'awaiting-publication' };

/** Tracks a viewer's command until its reply or a published plan confirms it. */
export interface TrackPick {
  at: V.PlaybackPlan;
  sent: SentOn;
  command: TracksCommand;
  origin: CommandOrigin;
  number: number;
  before: Before;
  lifecycle: PickLifecycle;
  /** A kind whose choice the player showed, then replaced with a newer viewer selection. */
  left: Record<TrackKind, boolean>;
  /** The source generation where the player last reported the requested selection. */
  recorded: TrackEvidence<number>;
  /** The first selection reported on the newest reopen after that generation. */
  first: TrackEvidence<Shown>;
  /** The source generation of a published plan that confirmed the requested selection. */
  confirmed: TrackEvidence<number>;
  /** The newest later plan on which the player followed the request with another selection. */
  passed: TrackEvidence<V.PlaybackPlan>;
}

/** After a track command's choice (`to`) was recorded for a kind: what the player showed before it, at the source generation and
 * on the file (track-match.ts `fileOf`) it was recorded on. A report there that still shows one of those is from before the
 * command, not a newer choice (`snapshot`). */
export interface Echo {
  from: Set<string | null>;
  to: string | null;
  sourceGeneration: number;
  file: string | undefined;
}

/** The plan shows what a track command asked for of `kind`. */
export function showsKind(plan: V.PlaybackPlan, command: TracksCommand, kind: TrackKind): boolean {
  return kind === 'audio' ? command.audioTrackId !== undefined && plan.selectedAudioTrackId === command.audioTrackId
    : command.subtitleTrackId !== undefined && (plan.selectedSubtitleTrackId ?? null) === command.subtitleTrackId;
}

/** A report recorded `pick`'s choice of `kind`, and on a later source (a reopen) the player first showed another selection (`first`). */
export function reopenedOther(pick: TrackPick, kind: TrackKind): boolean {
  const first = pick.first[kind], recorded = pick.recorded[kind];
  return !!first && recorded !== undefined && first.sourceGeneration > recorded
    && first.id !== (kind === 'audio' ? pick.command.audioTrackId : pick.command.subtitleTrackId);
}

/** The track command without the kinds `drop` names. */
export function withoutKinds(command: TracksCommand, drop: TrackEvidence<boolean>): TracksCommand {
  return { ...command, ...(drop.audio ? { audioTrackId: undefined } : {}), ...(drop.subtitle ? { subtitleTrackId: undefined } : {}) };
}
