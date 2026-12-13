// The player's focus hand-offs, as pure decisions; chrome.tsx carries them out through the shared requests
// (focus-request.ts). Pure. On a host that does not wait for presses (no press facts: Android TV, Vega, web,
// Windows) the host grants at once and its focus operation is the control's preferred focus as it mounts:
// Back claims the picture and hides in one step, as the controls hid before.
//
// On a host whose focus requests wait for remote presses (Apple TV):
// Back with the controls up starts a hand-off to the picture: the controls stay, mounted and focusable,
// while the picture's input asks for focus; they hide once it is granted (or the request failed or was
// dropped: the picture's preferred focus then takes it, as before). A declined request waits for the
// retry a press fact brings. Anything that takes the player elsewhere meanwhile (a panel, Up Next, a
// failure, playback ending, the route losing focus, the picture going away, the controls hidden another
// way) ends the hand-off and lets its request go without hiding; the first five also end a timeline
// hand-off (below). A second Back during the hand-off lets its request and steps go: one the player told
// apart from the first by its press (back-holds.ts) exits playback; one it cannot tell apart hides the old way.
// While a hand-off runs, the chrome does not idle out (hold.ts `active`).
//
// A timeline revealed from the kept picture asks for focus the same way, unless a hand-off to the
// picture runs (it must not replace the picture's request) or the player is elsewhere (playerElsewhere),
// which also lets a waiting timeline request and the kept picture go. When the kept picture goes, a timeline
// request still waiting is let go; a failed or dropped one lets the kept picture go, so focus does not
// stay on an invisible view.
import type { FocusRequestOutcome } from './focus-request';
import { PICTURE_TEST_ID, SCRUBBER_TEST_ID } from './remote-actions';

export type HandOffEvent =
  | { type: 'back'; laidOut: boolean; waits: boolean; identified?: boolean }
  | { type: 'laidOut' }
  | { type: 'outcome'; target: string; outcome: FocusRequestOutcome }
  | { type: 'interrupt'; pending: string | null }
  | { type: 'hidden' }
  | { type: 'timelineAsk'; kept: boolean; elsewhere: boolean }
  | { type: 'keptGone'; pending: string | null };

export interface HandOffStep {
  hiding: boolean;
  /** Ask focus for this target. */
  claim?: 'picture' | 'timeline';
  /** Let this player's request go. */
  release?: boolean;
  /** Let this player's timeline request go. */
  releaseTimeline?: boolean;
  /** Hide the controls. */
  hide?: boolean;
  /** Let the kept picture go. */
  unkeep?: boolean;
  /** A second press told apart from the first (identified): Back exits playback (the hold declines it, so
   * the screen closes). */
  exit?: boolean;
}

export function handOff(state: { hiding: boolean }, event: HandOffEvent): HandOffStep {
  const { hiding } = state;
  switch (event.type) {
    case 'back':
      if (!event.waits && !hiding) return { hiding: false, claim: 'picture', hide: true };
      if (hiding) return event.identified ? { hiding: false, release: true, exit: true } : { hiding: false, release: true, hide: true };
      return event.laidOut ? { hiding: true, claim: 'picture' } : { hiding: true };
    case 'laidOut':
      return hiding ? { hiding, claim: 'picture' } : { hiding };
    case 'outcome':
      if (event.target === PICTURE_TEST_ID) {
        return hiding && event.outcome !== 'declined' ? { hiding: false, hide: true } : { hiding };
      }
      if (event.target === SCRUBBER_TEST_ID && (event.outcome === 'failed' || event.outcome === 'dropped')) {
        return { hiding, unkeep: true };
      }
      return { hiding };
    case 'interrupt':
      // Also ends a timeline hand-off: its waiting request goes and the picture is no longer kept.
      if (hiding) return { hiding: false, release: true, unkeep: true };
      return event.pending === SCRUBBER_TEST_ID ? { hiding, releaseTimeline: true, unkeep: true } : { hiding, unkeep: true };
    case 'hidden':
      return hiding ? { hiding: false, release: true } : { hiding };
    case 'timelineAsk':
      return event.kept && !hiding && !event.elsewhere ? { hiding, claim: 'timeline' } : { hiding };
    case 'keptGone':
      return event.pending === SCRUBBER_TEST_ID ? { hiding, releaseTimeline: true } : { hiding };
  }
}

/** The timeline's ask, once per reveal: when it is both preferred and laid out, in either order. A later
 * layout (a resize) asks nothing; preferred turning off starts a new reveal. */
export function timelineAskBy(ask: () => void): { update(facts: { preferred: boolean; laidOut: boolean }): void } {
  let asked = false;
  return {
    update({ preferred, laidOut }) {
      if (!preferred) { asked = false; return; }
      if (asked || !laidOut) return;
      asked = true;
      ask();
    },
  };
}

/** Whether the timeline's focus for this reveal goes by request: decided as the reveal starts (preferred
 * with the request context), kept until preferred turns off, so the context going away mid-reveal never
 * turns on preferred focus. `previous` is the last answer. */
export function timelineByRequest(previous: boolean, preferred: boolean, byRequest: boolean): boolean {
  if (!preferred) return false;
  return previous || byRequest;
}

/** The player is elsewhere: a panel or the info card open, Up Next, a failure, playback ended, or the
 * route without focus. A hand-off ends then, without hiding the controls. */
export function playerElsewhere(facts: {
  upNext: boolean; failed: boolean; info: boolean; menuOpen: boolean; routeFocused: boolean; ended: boolean;
}): boolean {
  return facts.upNext || facts.failed || facts.info || facts.menuOpen || !facts.routeFocused || facts.ended;
}

/** How a reveal's timeline is focused, one way per host. `byRequest` (timelineByRequest): revealed from the
 * kept picture on a host that waits for presses, so asked through the player's request once preferred and
 * laid out, and not preferred. Otherwise by its preferred focus as it mounts or turns preferred
 * (focus-claim.ts, the host's focus operation as before); a host that does not wait for presses also claims
 * it through the player's requests, granted at once with no focus call (preferFocus). */
export function timelineFocus(preferred: boolean, byRequest: boolean, waits: boolean): { prefer: boolean; ask: boolean; claimAtOnce: boolean } {
  return { prefer: preferred && !byRequest, ask: preferred && byRequest, claimAtOnce: preferred && !byRequest && !waits };
}
