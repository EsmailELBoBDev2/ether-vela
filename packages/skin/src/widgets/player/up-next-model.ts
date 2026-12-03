import type { PlaybackPlan } from '@vela/player-api';

export const UP_NEXT_COUNTDOWN_MS = 10_000;
export const UP_NEXT_FALLBACK_SECONDS = 25;

/** Up Next starts at the tail credits: a `final` range, or an unflagged one that reaches the known end (a range
 * that runs to or past it ends exactly there). Credits with a scene after them and no tail credits leave it to the end. */
export function upNextStart(markers: PlaybackPlan['markers'], duration: number): number | null {
  const credits = (markers ?? []).filter(marker => marker.kind === 'credits' &&
    Number.isFinite(marker.startSeconds) && marker.startSeconds >= 0 && marker.endSeconds > marker.startSeconds);
  const known = Number.isFinite(duration) && duration > 0;
  const marker = credits.find(item => item.final) ?? (known ? credits.findLast(item => item.endSeconds >= duration) : undefined);
  if (marker) return marker.startSeconds;
  if (credits.length) return null;
  return known ? Math.max(duration / 2, duration - UP_NEXT_FALLBACK_SECONDS) : null;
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
