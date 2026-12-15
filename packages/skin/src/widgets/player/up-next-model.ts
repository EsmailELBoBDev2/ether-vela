import { markerAt, skipMarkers, UP_NEXT_SECONDS } from '@vela/core';
import type { PlayerChromeState } from './context';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';

/** The furthest before the end an Up Next card without final credits starts: the longest countdown choice. */
export const UP_NEXT_LEAD_MAX_SECONDS = Math.max(...UP_NEXT_SECONDS);

export interface UpNextStart {
  seconds: number;
  source: 'credits' | 'fallback';
}

function fallbackStart(end: number, countdownSeconds: number): number | null {
  return Number.isFinite(end) && end > 0 ? Math.max(end / 2, end - countdownSeconds) : null;
}

/** Up Next uses the same tail rule as Skip credits, including previews after the credits. Without tail credits
 * (none, or only credits with a scene after them) the card starts the viewer's countdown before `end` (where
 * playback really ends, see upNextEnd), so the countdown reaches zero as the title ends, and never before the
 * middle of a short title. Markers are read on the plan's `duration`. */
export function upNextStart(markers: PlaybackPlan['markers'], duration: number, countdownSeconds: number, end = duration): UpNextStart | null {
  const credits = skipMarkers(markers ?? [], duration)?.filter(marker => marker.kind === 'credits') ?? [];
  const marker = credits.find(item => item.final);
  if (marker) return { seconds: marker.startSeconds, source: 'credits' };
  const seconds = fallbackStart(end, countdownSeconds);
  return seconds === null ? null : { seconds, source: 'fallback' };
}

/** Where playback ends for a card without tail credits. A verified local file ends at its own duration once the
 * engine knows it, which can differ from the catalogue runtime; anything else keeps the plan's full timeline (a
 * multipart source reports one part's duration). */
export function upNextEnd(step: { sessionId: string; duration: number; engineDuration?: number }): number {
  const local = step.engineDuration;
  return step.sessionId.startsWith('local-') && local !== undefined && Number.isFinite(local) && local > 0 ? local : step.duration;
}

/** A fallback card's time left at a position, measured to the same end as its start (upNextEnd). */
export function upNextTimeLeftMs(source: UpNextStart['source'] | null, end: number, position: number): number | null {
  return source === 'fallback' ? Math.max(0, end - position) * 1000 : null;
}

/** The source of a card that is due at a position, or null. A fallback card waits while credits that are not the
 * tail credits run, so Skip credits (button or automatic) keeps them as it does without a card; after them it shows
 * for whatever time is left, so credits that run almost to the end without being final leave it only that moment. */
export function upNextDue(start: UpNextStart | null, markers: PlaybackPlan['markers'], position: number): UpNextStart['source'] | null {
  if (!start || !(position >= start.seconds)) return null;
  if (start.source === 'fallback') {
    const marker = markerAt(markers, position);
    if (marker?.kind === 'credits' && !marker.final) return null;
  }
  return start.source;
}

type UpNextPlan = Pick<PlaybackPlan, 'sessionId' | 'durationSeconds' | 'markers'>;

/** Check before pacing the clock so the card can use the first report at its actual media-time boundary. */
export function fallbackUpNextDue(plan: UpNextPlan, snapshot: Snapshot | null, countdownSeconds: number): boolean {
  if (!snapshot || snapshot.sessionId !== plan.sessionId || snapshot.seekTarget !== null) return false;
  const duration = plan.durationSeconds || snapshot.duration || 0;
  const end = upNextEnd({ sessionId: plan.sessionId, duration, engineDuration: snapshot.duration ?? undefined });
  const seconds = fallbackStart(end, countdownSeconds);
  if (seconds === null || snapshot.position < seconds) return false;
  return upNextDue(upNextStart(plan.markers, duration, countdownSeconds, end), plan.markers, snapshot.position) === 'fallback';
}

/** What the engine has said about the end of one session: whether it reached its end of file. */
export interface EndWatch {
  sessionId: string;
  eof: boolean;
}

export const END_WATCH_INITIAL: EndWatch = { sessionId: '', eof: false };

/** Steps the watch on each report. A genuine end of file reaches the player before the server ends the session,
 * so an engine end counts only while the server has not ended it, at the end of the full timeline (a multipart
 * source can end before it does). Once the server has ended the session nothing changes the watch: a Play or a
 * host resuming then is no end. Before that, playing again or a position back before the end clears an end. A new session starts clean. */
export function watchEnd(watch: EndWatch, step: { sessionId: string; server: boolean; state: Snapshot['state']; position: number; duration: number; engineDuration?: number }): EndWatch {
  const current = watch.sessionId === step.sessionId ? watch : { ...END_WATCH_INITIAL, sessionId: step.sessionId };
  if (step.server) return current;
  // A verified local file has its own EOF, which can differ from the catalogue runtime.
  const duration = step.sessionId.startsWith('local-') ? step.engineDuration ?? step.duration : step.duration;
  const atEnd = !duration || step.position >= duration - 2;
  const eof = step.state === 'ended' ? atEnd || current.eof : step.state !== 'playing' && atEnd && current.eof;
  return eof === current.eof ? current : { ...current, eof };
}

/** Advance on a player EOF or when core has classified a server end as completion. */
export function upNextEnded(watch: EndWatch, serverCompleted: boolean): boolean {
  return watch.eof || serverCompleted;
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
  /** The timeline basis of a fallback clock's last setting (see EndIn). */
  basis?: string;
}

export interface UpNextState {
  phase: 'waiting' | 'counting' | 'dismissed' | 'confirm' | 'advance';
  clock: Clock;
}

export const UP_NEXT_INITIAL: UpNextState = {
  phase: 'waiting', clock: { durationMs: 0, remainingMs: 0, startedAt: null },
};

export interface EndIn {
  ms: number;
  at: number;
  rate: number;
  /** The playback rate, the end and the count of explicit seeks behind this reading. When it changes the clock is
   * set from the reading as it is; the tolerance for late reports applies only on one basis. */
  basis?: string;
}

/** The hook's reading of the time left: kept, with the time it was first seen, while nothing in it changes. */
export interface UpNextReading {
  key: string;
  endIn: EndIn | null;
}

export const READING_INITIAL: UpNextReading = { key: '', endIn: null };

type SeekSnapshot = Pick<Snapshot, 'sessionId' | 'seekGeneration' | 'seekTarget' | 'waiting' | 'state'>;

interface UpNextSeekWatch {
  sessionId: SeekSnapshot['sessionId'];
  generation: number;
  pending: boolean;
  landed: number;
}

/** Follow accepted engine reports before chrome pacing can hide a pending seek. A new seek generation
 * covers server seeks, and a reported target covers device-local seeks that keep that generation. */
export function watchUpNextSeek(previous: UpNextSeekWatch | undefined, report: SeekSnapshot): UpNextSeekWatch {
  const landed = previous?.landed ?? 0;
  const generation = report.seekGeneration;
  const pending = report.seekTarget !== null || (previous !== undefined && previous.sessionId === report.sessionId &&
    (previous.pending || generation > previous.generation));
  const settled = pending && report.seekTarget === null && !report.waiting &&
    (report.state === 'playing' || report.state === 'paused');
  return { sessionId: report.sessionId, generation, pending: pending && !settled, landed: landed + Number(settled) };
}

/** Keep the timestamp while the reading and its timeline basis stay the same. */
export function readUpNext(previous: UpNextReading, input: { endInMs: number | null; rate: number; end: number; landedSeeks: number;
  playing: boolean; available: boolean }, now: number): UpNextReading {
  const basis = `${input.rate}|${input.end}|${input.landedSeeks}`;
  const key = `${input.endInMs}|${input.rate}|${input.playing}|${input.available}|${basis}`;
  if (previous.key === key) return previous;
  return { key, endIn: input.endInMs === null ? null : { ms: input.endInMs, at: now, rate: input.rate, basis } };
}

interface Frame {
  now: number;
  countdownMs: number;
  available: boolean;
  startSource: UpNextStart['source'] | null;
  /** For a fallback start: the title's time left at the last reported position, when that report was seen
   * (`at`, the same clock as `now`) and the playback rate. The countdown is the wall time to the end it gives. */
  endIn?: EndIn | null;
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
    // Paused inside the tail, a fallback count shows the time left at the reported position (a seek while paused
    // moves it). One that reached zero comes back only for more than FALLBACK_RAISE_MS left (a seek back).
    if (state.phase === 'counting' && frame.startSource === 'fallback' && frame.endIn) {
      const { basis } = frame.endIn;
      const rate = Number.isFinite(frame.endIn.rate) && frame.endIn.rate > 0 ? frame.endIn.rate : 1;
      const held = Math.max(0, frame.endIn.ms) / rate;
      const atZero = clock.startedAt === null && clock.remainingMs === 0;
      const same = basis === clock.basis;
      return (same && atZero && held <= FALLBACK_RAISE_MS) || (same && clock.startedAt === null && clock.remainingMs === held) ? state
        : { ...state, clock: withBasis({ ...clock, durationMs: Math.max(clock.durationMs, held), remainingMs: held, startedAt: null }, basis) };
    }
    return clock.startedAt === null ? state : { ...state, clock: { ...clock, remainingMs: remaining, startedAt: null } };
  }
  if (!frame.startSource) return UP_NEXT_INITIAL;
  if (frame.startSource === 'fallback' && frame.endIn) return tickFallback(state, frame, frame.endIn);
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

/**
 * A fallback countdown runs to the end of the title: its deadline is the last reported position's time left at
 * the playback rate, so it counts real seconds until the end and reaches zero there. An explicit seek, a change of
 * speed or a change of the end (a new EndIn basis) sets it from the reading as it is, paused or at zero too, which
 * can raise it (8 s left at 1x is 16 s at 0.5x). On one basis, ordinary position reports keep a tolerance: during
 * uninterrupted playback the shown time never goes up; a later deadline is taken only when it is more than
 * FALLBACK_RAISE_MS later (a stall the player did not report as waiting), an earlier one when it is more than
 * FALLBACK_LOWER_MS earlier. A count that reached zero starts again only when a report shows more than
 * FALLBACK_RAISE_MS left; a report up to that much late leaves it at zero. A stall the player reports as waiting
 * holds the count at the time left, like a pause.
 */
function tickFallback(state: UpNextState, frame: Frame, endIn: EndIn): UpNextState {
  const { clock } = state;
  const rate = Number.isFinite(endIn.rate) && endIn.rate > 0 ? endIn.rate : 1;
  const target = endIn.at + Math.max(0, endIn.ms) / rate;
  const left = Math.max(0, target - frame.now);
  const at = (remainingMs: number, durationMs = clock.durationMs): UpNextState => ({ phase: 'counting', clock: withBasis(remainingMs > 0
    ? { durationMs, remainingMs, startedAt: frame.now }
    : { durationMs, remainingMs: 0, startedAt: null }, endIn.basis) });
  if (state.phase === 'waiting') return at(left, Math.max(frame.countdownMs, left));
  // An explicit seek or a change of speed or end: the reading is the time left, whatever the clock showed.
  if (endIn.basis !== clock.basis) return at(left, Math.max(clock.durationMs, left));
  if (clock.startedAt === null) {
    // Held at zero: stays unless a report shows real time left. Held by a pause or a busy timeline: goes on.
    if (clock.remainingMs === 0) return left > FALLBACK_RAISE_MS ? at(left, Math.max(clock.durationMs, left)) : state;
    return at(left);
  }
  const deadline = clock.startedAt + clock.remainingMs;
  if (target > deadline + FALLBACK_RAISE_MS || target < deadline - FALLBACK_LOWER_MS) {
    return at(left, Math.max(clock.durationMs, left));
  }
  return frame.now >= deadline ? at(0) : state;
}

function withBasis(clock: Clock, basis: string | undefined): Clock {
  return basis === undefined ? clock : { ...clock, basis };
}

/** How much later a fallback deadline must be before the shown time goes up again (a seek back or a stall, not the
 * jitter of a late position report). */
const FALLBACK_RAISE_MS = 1000;
/** How much earlier it must be before the clock is set again (smaller changes are report jitter). */
const FALLBACK_LOWER_MS = 250;
