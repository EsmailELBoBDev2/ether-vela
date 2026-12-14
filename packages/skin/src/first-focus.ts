import type { Focusable } from './escape';
import { mayRetryOpeningFocus, openingFocusPriority, openingWindowOpen, takesOpeningFocus } from './route-focus-policy';

export interface RouteFocus {
  /** A press button of the route was drawn. */
  offer(target: Focusable, action: string, titlePrimary?: boolean, request?: () => void): void;
  /** A static hero's primary button finished its first native layout. */
  primaryLaidOut(target: Focusable): void;
  /** Something in the route took focus. */
  focused(target?: Focusable): void;
}

type Cancel = () => void;

interface FocusEnvironment {
  move(target: Focusable, opened: number): void;
  viewerMovedSince(opened: number): boolean;
  pressedSince(opened: number): boolean;
  activeElement(): unknown;
  whenLaidOut(target: Focusable, titlePrimary: boolean, ready: () => void): void;
  now?: () => number;
  schedule?: (ms: number, callback: () => void) => Cancel;
}

function after(ms: number, callback: () => void): Cancel {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
}

/** A late title or hero can still offer its opening action within this window. */
const OPENING_MS = 5000;
/** Give a play action a chance to arrive before taking the first content action. */
const PRIMARY_WAIT_MS = 500;
/** Retry a focus request after the opening motion has settled. */
const SETTLED_MS = 700;

export function firstFocus({
  move, viewerMovedSince, pressedSince, activeElement, whenLaidOut, now = Date.now, schedule = after,
}: FocusEnvironment): RouteFocus {
  const opened = now();
  const deadline = opened + OPENING_MS;
  let settled = false;
  let priority = 0;
  let requested: Focusable | undefined;
  let layoutTarget: Focusable | undefined;
  let retry: Cancel | undefined;
  let fallback: Cancel | undefined;
  const open = () => !settled && openingWindowOpen(now(), deadline, priority);
  const settle = () => {
    settled = true;
    fallback?.();
    retry?.();
  };
  const focus = (target: Focusable, rank: number, fromLayout = false, request = () => move(target, opened)) => {
    if (!open() || !takesOpeningFocus(rank, priority, viewerMovedSince(opened))) return;
    priority = rank;
    if (fromLayout) layoutTarget = target;
    retry?.();
    requested = target;
    request();
    // A route that opens with a motion (the title card fades and rises in) cannot take focus while
    // it is still all but transparent: the engine refuses it and falls back to whatever it likes
    // (the card's close button). Asked again once the motion has settled, unless the viewer has
    // pressed something meanwhile.
    if (settled || requested !== target) return;
    const openingTarget = activeElement();
    retry = schedule(SETTLED_MS, () => {
      const focusChanged = activeElement() !== openingTarget;
      if (mayRetryOpeningFocus(viewerMovedSince(opened), focusChanged)) request();
    });
  };
  // Measured once laid out; a control off the first screen is passed over.
  const tryFocus = (target: Focusable, rank: number, titlePrimary: boolean, request?: () => void) => {
    whenLaidOut(target, titlePrimary, () => focus(target, rank, false, request));
  };
  return {
    offer(target, action, titlePrimary = false, request) {
      const rank = openingFocusPriority(action, titlePrimary);
      if (!open() || rank <= priority) return;
      if (action === 'play' || titlePrimary) {
        tryFocus(target, rank, titlePrimary, request);
        return;
      }
      if (fallback) return;
      fallback = schedule(PRIMARY_WAIT_MS, () => tryFocus(target, rank, false, request));
    },
    primaryLaidOut(target) {
      focus(target, openingFocusPriority('play'), true);
    },
    focused(target) {
      if ((target && target === layoutTarget) || pressedSince(opened)) settle();
      if (target && target === requested) {
        requested = undefined;
        retry?.();
      }
    },
  };
}
