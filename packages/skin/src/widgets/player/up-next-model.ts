import type { PlayerChromeState } from './context';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';

export const UP_NEXT_FALLBACK_SECONDS = 25;

export interface UpNextStart {
  seconds: number;
  source: 'credits' | 'fallback';
}

/** Up Next starts at the tail credits: a `final` range, or an unflagged one that reaches the known end (a range
 * that runs to or past it ends exactly there). Credits with a scene after them and no tail credits leave it to the end. */
export function upNextStart(markers: PlaybackPlan['markers'], duration: number): UpNextStart | null {
  const credits = (markers ?? []).filter(marker => marker.kind === 'credits' &&
    Number.isFinite(marker.startSeconds) && marker.startSeconds >= 0 && marker.endSeconds > marker.startSeconds);
  const known = Number.isFinite(duration) && duration > 0;
  const marker = credits.find(item => item.final) ?? (known ? credits.findLast(item => item.endSeconds >= duration) : undefined);
  if (marker) return { seconds: marker.startSeconds, source: 'credits' };
  if (credits.length) return null;
  return known ? { seconds: Math.max(duration / 2, duration - UP_NEXT_FALLBACK_SECONDS), source: 'fallback' } : null;
}

/** What the engine has said about the end of one session: whether it is paused (by the viewer, a headset,
 * the system or picture in picture alike) and whether it reached its end of file. */
export interface EndWatch {
  sessionId: string;
  paused: boolean;
  eof: boolean;
}

export const END_WATCH_INITIAL: EndWatch = { sessionId: '', paused: false, eof: false };

/** Steps the watch on each report. A genuine end of file reaches the player before the server ends the session,
 * so an engine end counts only while the server has not ended it, at the end of the full timeline (a multipart
 * source can end before it does). Once the server has ended the session nothing changes the watch: a Play or a
 * host resuming then is no end. Before that, playing again or a position back before the end clears an end, and
 * a pause counts whoever paused. A new session starts clean. */
export function watchEnd(watch: EndWatch, step: { sessionId: string; server: boolean; state: Snapshot['state']; position: number; duration: number }): EndWatch {
  const current = watch.sessionId === step.sessionId ? watch : { ...END_WATCH_INITIAL, sessionId: step.sessionId };
  if (step.server) return current;
  const atEnd = !step.duration || step.position >= step.duration - 2;
  const eof = step.state === 'ended' ? atEnd || current.eof : step.state !== 'playing' && atEnd && current.eof;
  const paused = step.state === 'paused' ? true : step.state === 'playing' ? false : current.paused;
  return eof === current.eof && paused === current.paused ? current : { ...current, eof, paused };
}

/** The end Up Next advances from: the engine's end of file, or the server ending a session that was not paused. */
export function upNextEnded(watch: EndWatch, server: boolean): boolean {
  return watch.eof || (server && !watch.paused);
}

/** The detail page to open after the shared end and Up Next decisions have settled. */
export function endReturnTitle(options: {
  title: NonNullable<PlayerChromeState['endReturn']>['title'];
  ended: boolean;
  excluded: boolean;
  nextPending: boolean;
}): string | null {
  const { title, ended, excluded, nextPending } = options;
  if (!ended || excluded || nextPending || title.media) return null;
  if (title.kind === 'movie') return title.id;
  if (title.kind === 'episode') return title.showId || null;
  return null;
}

interface Clock {
  durationMs: number;
  remainingMs: number;
  startedAt: number | null;
}

export interface UpNextState {
  phase: 'waiting' | 'counting' | 'dismissed' | 'confirm' | 'advance';
  clock: Clock;
}

export const UP_NEXT_INITIAL: UpNextState = {
  phase: 'waiting', clock: { durationMs: 0, remainingMs: 0, startedAt: null },
};

interface Frame {
  now: number;
  countdownMs: number;
  available: boolean;
  startSource: UpNextStart['source'] | null;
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
    return clock.startedAt === null ? state : { ...state, clock: { ...clock, remainingMs: remaining, startedAt: null } };
  }
  if (!frame.startSource) return UP_NEXT_INITIAL;
  if (state.phase === 'waiting') {
    return { phase: 'counting', clock: { durationMs: frame.countdownMs, remainingMs: frame.countdownMs, startedAt: frame.now } };
  }
  if (remaining === 0) {
    if (frame.startSource === 'credits') return finish();
    return clock.startedAt === null ? state : { ...state, clock: { ...clock, remainingMs: 0, startedAt: null } };
  }
  return clock.startedAt === null
    ? { phase: 'counting', clock: { ...clock, remainingMs: remaining, startedAt: frame.now } }
    : state;
}
