import type { PlaybackPlan, Snapshot } from '@vela/player-api';

export const UP_NEXT_COUNTDOWN_MS = 10_000;
export const UP_NEXT_FALLBACK_SECONDS = 25;

/** Prefer tail credits when an episode has a scene between credits ranges. */
export function upNextStart(markers: PlaybackPlan['markers'], duration: number): number | null {
  const credits = (markers ?? []).filter(marker => marker.kind === 'credits' &&
    Number.isFinite(marker.startSeconds) && marker.startSeconds >= 0 && marker.endSeconds > marker.startSeconds);
  const marker = credits.find(item => item.final) ?? credits.at(-1);
  if (marker) return marker.startSeconds;
  return Number.isFinite(duration) && duration > 0
    ? Math.max(duration / 2, duration - UP_NEXT_FALLBACK_SECONDS)
    : null;
}

/** Whether the viewer had paused, as of the last playing or paused report: an engine can report its own end
 * once the server ends the session, and the pause before it still counts. */
export function viewerPaused(paused: boolean, state: Snapshot['state']): boolean {
  return state === 'paused' ? true : state === 'playing' ? false : paused;
}

/** The end Up Next advances from: the player at the end of the full timeline, or the server ending the
 * session. A session the server ends while the viewer is paused (before the credits) is no such end. */
export function upNextEnded(end: { server: boolean; player: boolean; paused: boolean; position: number; duration: number }): boolean {
  return (end.server && !end.paused) || (end.player && (!end.duration || end.position >= end.duration - 2));
}

interface Clock {
  remainingMs: number;
  startedAt: number | null;
}

export interface UpNextState {
  phase: 'waiting' | 'counting' | 'dismissed' | 'confirm' | 'advance';
  clock: Clock;
}

export const UP_NEXT_INITIAL: UpNextState = {
  phase: 'waiting', clock: { remainingMs: UP_NEXT_COUNTDOWN_MS, startedAt: null },
};

interface Frame {
  now: number;
  available: boolean;
  inCredits: boolean;
  playing: boolean;
  ended: boolean;
  streak: number;
  promptAfter: number;
}

export function playbackActivity(streak: number, event: 'input' | 'autoplay'): number {
  return event === 'input' ? 0 : streak + 1;
}

export function dismissUpNext(state: UpNextState): UpNextState {
  return { ...state, phase: 'dismissed' };
}

export function tickUpNext(state: UpNextState, frame: Frame): UpNextState {
  if (state.phase === 'dismissed' || state.phase === 'advance' || state.phase === 'confirm') return state;

  const { clock } = state;
  const remaining = clock.startedAt === null ? clock.remainingMs :
    Math.max(0, clock.remainingMs - (frame.now - clock.startedAt));
  const finish = () => ({ ...state, phase: (frame.promptAfter > 0 && frame.streak >= frame.promptAfter
    ? 'confirm' : 'advance') as 'confirm' | 'advance' });

  if (frame.available && frame.ended) return finish();
  if (!frame.available || !frame.playing) {
    return clock.startedAt === null ? state : { ...state, clock: { remainingMs: remaining, startedAt: null } };
  }
  if (!frame.inCredits) return UP_NEXT_INITIAL;
  if (remaining === 0) return finish();
  return clock.startedAt === null
    ? { phase: 'counting', clock: { remainingMs: remaining, startedAt: frame.now } }
    : state;
}
