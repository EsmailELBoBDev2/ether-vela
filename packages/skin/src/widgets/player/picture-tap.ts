// What a finger or a pen on the picture does (phones, tablets and touch browsers, chrome.tsx). One
// tap shows a hidden chrome or hides a standing one at once, as it always has; a second tap on the
// same half within the double-tap window makes it a double tap, which steps ten seconds (back on
// the left half, forward on the right) and leaves the chrome as it stood before the first tap.
// Each further tap on that half while the run lasts steps again, and one badge counts the run.
import { clampSeek, type TimeshiftWindow } from '@vela/core';
import { PICTURE_TEST_ID } from './remote-actions';

/** A second tap within this many milliseconds of the first is a double tap. */
export const DOUBLE_TAP_MS = 300;
/** Once a double tap has stepped, a tap on the same half within this long steps again; the badge
 * stands this long after the last tap, so a tap while it shows adds to it. */
export const TAP_RUN_MS = 800;
/** One step, as the step buttons, the keyboard and the remote take it. */
export const TAP_STEP_SECONDS = 10;

export type TapSide = 'back' | 'forward';

/** What the picture reads of a press: a finger's place, and on the web what pressed and whether
 * the browser itself (not a script) sent it. */
export interface PicturePress {
  pageX?: number;
  pointerType?: string;
  isTrusted?: boolean;
}

/**
 * The half of the picture a finger or a pen tapped: the left half steps back and the right half
 * forward, as the timeline runs. Null for a press with no place (a key, a remote's select) and
 * for a mouse, whose clicks keep their own meaning (picture-click.ts). On the web, `touched` says
 * whether a finger or a pen pressed the picture in this click's gesture (pictureGesture).
 */
export function tapSide(press: PicturePress, width: number, web?: { touched: boolean }): TapSide | null {
  if (typeof press.pageX !== 'number' || width <= 0) return null;
  // Native presses name no pointer. A browser names the mouse, and a key press by an empty type; a
  // click that names nothing (an older browser, a synthetic activation) counts only when the browser
  // sent it after a finger or a pen pressed the picture.
  const pointer = web && press.pointerType === undefined ? (web.touched && press.isTrusted === true ? 'touch' : 'mouse') : press.pointerType;
  if (pointer !== undefined && pointer !== 'touch' && pointer !== 'pen') return null;
  return press.pageX < width / 2 ? 'back' : 'forward';
}

/** The run of taps so far. */
export interface TapMemory {
  at: number;
  side: TapSide | null;
  /** How the chrome stood before the run's first tap. */
  chromeUp: boolean;
  /** Seconds the run has stepped: none after a single tap. */
  seconds: number;
  /** The run has stepped (it may have stepped less than a second, at either end). */
  stepped: boolean;
}

export const NO_TAP: TapMemory = { at: Number.NEGATIVE_INFINITY, side: null, chromeUp: false, seconds: 0, stepped: false };

export interface PictureTap {
  now: number;
  side: TapSide | null;
  /** The chrome stands. */
  chromeUp: boolean;
  /** How far a step that way would move the picture: ten seconds, less near either end, nothing
   * at it or where the picture cannot be stepped (a channel at the live edge, no plan, the end). */
  reach: number;
  /** When (the same clock) a control, a menu or a scrub was last used, or the title or the session
   * changed: a run never reaches across it. */
  interruptedAt: number;
  /** A scrub is in progress: the tap is a single tap and starts no run. */
  scrubbing: boolean;
}

export interface TapOutcome {
  memory: TapMemory;
  /**
   * `single`: what one tap has always done. `step`: step that way. `spent`: a further tap of a
   * run that has reached the start or the end, which keeps the badge and does nothing else.
   */
  kind: 'single' | 'step' | 'spent';
  /** With a double tap's first step: put the chrome back as it stood before the first tap. */
  chrome: 'show' | 'hide' | null;
}

/**
 * The first tap always acts at once, so showing the controls never waits for a second tap that may
 * not come. A double tap then undoes what its first tap did to the chrome, from the state recorded
 * with that tap rather than from one a redraw may not have delivered yet.
 */
export function pictureTap(last: TapMemory, tap: PictureTap): TapOutcome {
  const single: TapOutcome = {
    memory: { at: tap.now, side: tap.scrubbing ? null : tap.side, chromeUp: tap.chromeUp, seconds: 0, stepped: false },
    kind: 'single',
    chrome: null,
  };
  if (!tap.side || tap.scrubbing || tap.side !== last.side || tap.interruptedAt >= last.at) return single;
  if (tap.now - last.at >= (last.stepped ? TAP_RUN_MS : DOUBLE_TAP_MS)) return single;
  if (tap.reach <= 0) return last.stepped ? { memory: { ...last, at: tap.now }, kind: 'spent', chrome: null } : single;
  return {
    memory: { ...last, at: tap.now, seconds: last.seconds + tap.reach, stepped: true },
    kind: 'step',
    chrome: last.stepped ? null : last.chromeUp ? 'show' : 'hide',
  };
}

/** On the web: whether a finger or a pen pressed the picture in the gesture under way, after `event`.
 * A gesture the browser cancels (a scroll, a system gesture) ends without a tap; each press on the
 * picture takes the mark (chrome.tsx tapStage). */
export function pictureGesture(touched: boolean, event: { type: string; pointerType?: string }): boolean {
  if (event.type === 'pointerdown') return event.pointerType === 'touch' || event.pointerType === 'pen';
  if (event.type === 'pointercancel') return false;
  return touched;
}

/** The engine has measured the live window itself. The web engine echoes the plan's bounds
 * (`edgeSource: 'server'`) until it has its own. */
export function engineWindow(live: { edgeSeconds: number | null; edgeSource?: string | null } | null | undefined): boolean {
  return live?.edgeSeconds != null && live.edgeSource !== 'server';
}

/** What a double tap's step reads of the player (chrome.tsx). */
export interface StepPlace {
  /** No plan yet, the end, or a failure: the step buttons are disabled. */
  blocked: boolean;
  /** A channel, or a programme on air played from its start. */
  live: boolean;
  /** A programme from the archive (Start over or catch-up), which a step never returns to live. */
  archive: boolean;
  /** The channel's rewind window, when it has one. */
  window: Pick<TimeshiftWindow, 'start' | 'edge' | 'delayed' | 'startOver'> | null;
  /** The engine itself has reported the window (a seek before then is refused: live.tsx). */
  engineWindow: boolean;
  duration: number;
  /** Where the step counts from and where it lands, as the step buttons take it (chrome.tsx stepTarget). */
  from: number;
  to: number;
  /** The step returns a channel to live instead of seeking. */
  toLive: boolean;
}

/** How far a double tap's step would move the picture that way: nothing where the step buttons are
 * absent or disabled (bars.tsx), or within a second of the start or the end. */
export function tapReach(delta: number, place: StepPlace): number {
  const { window } = place;
  if (place.blocked || (place.live && (!window || !place.engineWindow))) return 0;
  if (delta > 0 && (window ? !window.delayed && !window.startOver : place.duration <= 0)) return 0;
  // Where the seek lands (chrome.tsx seek): a channel's step to live goes there, and any other step
  // in a window stops short of the edge by the stream's latency.
  const to = window && !(place.toLive && !place.archive) ? clampSeek(window, place.to) : place.to;
  const reach = delta < 0 ? place.from - to : to - place.from;
  return reach >= 1 ? reach : 0;
}

/** What the page's pointer listener (idle.ts) reads of an event. */
export interface PagePointer {
  type: string;
  pointerType?: string;
  /** The buttons held: none while a pen only hovers. */
  buttons?: number;
  target: unknown;
}

/**
 * A finger or a pen pressed on the picture. That press is the picture's own tap, which decides
 * between showing and hiding from how the chrome stood before it, so the page must not wake the
 * chrome for it first: every tap on a hidden chrome would then hide what its own press had just
 * shown. A mouse, and a pen that only hovers, wake the chrome as any pointer movement does.
 */
export function pictureTouch(event: PagePointer): boolean {
  if (!event.pointerType || event.pointerType === 'mouse') return false;
  if (event.type !== 'pointerdown' && !event.buttons) return false;
  const target = event.target as { getAttribute?(name: string): string | null } | null;
  return target?.getAttribute?.('data-testid') === PICTURE_TEST_ID;
}
