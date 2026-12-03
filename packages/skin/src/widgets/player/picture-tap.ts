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

/** What the picture's pointer events have said of the press under way, and when: a finger or a pen
 * pressed it, something else did (or the host cancelled the gesture), or nothing has since the last
 * press. */
export type PictureGesture = { pointer: 'finger' | 'other'; at: number } | null;

export const NO_GESTURE: PictureGesture = null;

/** A click that says `mouse` this soon after a finger's or a pen's pointerdown on the picture is
 * that press's own: WebKit follows a tap's touch pointerdown with a compatibility click that names
 * the mouse. */
export const TOUCH_CLICK_MS = 1000;

/** The gesture after one of the picture's pointer events. Its handler names the kind, because a
 * native pointer payload carries no `type`. A gesture the host cancels (a scroll, a system
 * gesture) ends without a finger's tap, and a script's pointerdown is no finger's. A mouse button
 * let go over the picture makes the click that follows the mouse's, whatever touched it meanwhile. */
export function pictureGesture(gesture: PictureGesture, kind: 'down' | 'up' | 'cancel', event: { pointerType?: string; isTrusted?: boolean }, now: number): PictureGesture {
  if (kind === 'up') return event.pointerType === 'mouse' && event.isTrusted !== false ? { pointer: 'other', at: now } : gesture;
  const finger = kind === 'down' && event.isTrusted !== false && (event.pointerType === 'touch' || event.pointerType === 'pen');
  return { pointer: finger ? 'finger' : 'other', at: now };
}

/** What the host says of its input (the picture's SkinHost and android-pointer.ts). */
export interface PressHost {
  /** The host delivers pointer events (onPointerDown, onPointerCancel) to the picture. */
  pointers: boolean;
  /** A mouse is in use where the host has no pointer events to say so. */
  mouse: boolean;
}

/**
 * This press on the picture came from a finger or a pen, the one fact that picks between a tap and a
 * mouse click (chrome.tsx tapStage). A press with no place (a key, a television's select) never
 * does. A click that names its pointer is taken at its word, except a browser's click that says
 * `mouse` within TOUCH_CLICK_MS of a finger's or a pen's pointerdown in its gesture, which is that
 * finger's. For a click that names none, a script's never counts, and on a host with pointer events
 * only a finger's or a pen's pointerdown in its gesture makes it one. A host without them reports
 * its input itself.
 */
export function fingerPress(gesture: PictureGesture, press: PicturePress, host: PressHost, now: number): boolean {
  if (typeof press.pageX !== 'number') return false;
  if (press.pointerType === 'mouse' && press.isTrusted !== false && gesture?.pointer === 'finger'
    && now - gesture.at < TOUCH_CLICK_MS) return true;
  if (press.pointerType !== undefined) return press.pointerType === 'touch' || press.pointerType === 'pen';
  if (press.isTrusted === false) return false;
  if (host.pointers) return gesture?.pointer === 'finger';
  return !host.mouse;
}

/** The half of the picture a finger or a pen tapped: the left half steps back and the right half
 * forward, as the timeline runs. */
export function tapSide(press: PicturePress, width: number): TapSide | null {
  if (typeof press.pageX !== 'number' || width <= 0) return null;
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
