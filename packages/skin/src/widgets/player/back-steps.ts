// The Back hand-off's steps, on a host that reports press facts (Apple TV). Pure.
//
// Back with the controls up keeps them, mounted and focusable, until the picture is granted focus
// (hand-off.ts). A Left or Right that begins on one of those controls in that window and ends normally
// is the first step, as if it had begun on the picture (the maintainer's ruling on #160: Back, Right, Right
// from 0:31 gives 0:51). The window is bound by the scope's facts in delivered order, never by time: it
// opens at a Menu end that hides the controls (the chrome's Back action is `controls` then) and takes
// presses that begin after it, on a control (not the picture, whose presses step already, and not an
// unknown origin), until the picture is granted or the hand-off is abandoned. Such a press's own `ended`
// fact makes one step due; keys.ts takes it once the controls have hidden, as an ordinary picture step
// (windowStepEvent through routing: the same seek and timeline reveal, with the picture kept). An abandoned
// hand-off drops it; `cancelled` and `reset` step nothing, nor does a press
// React Native turned into a long press. Its React Native key event is swallowed (keys.ts and idle.ts
// both ask, with the same answer), so ordinary routing neither steps it again nor wakes the chrome. The
// key event and the end fact arrive in no fixed order; the event carries no press id, so it is matched to
// the oldest window press of its direction not yet matched.
import type { PlayerPressFact } from '../../tv-focus';
import { PICTURE_TEST_ID } from './remote-actions';

type Direction = -1 | 1;
interface WindowPress { id: number; direction: Direction; long: boolean; matched: boolean; ended: boolean }
interface KeyEvent { eventType: string; eventKeyAction?: number }

const UNKNOWN_ORIGINS = new Set(['', 'none', 'player-chrome', PICTURE_TEST_ID]);

function direction(type: string): Direction | null {
  return type === 'right' || type === 'longRight' ? 1 : type === 'left' || type === 'longLeft' ? -1 : null;
}

export interface BackSteps {
  /** A press fact, with whether a Back now hides the controls through the hand-off. */
  fact(fact: PlayerPressFact, backHidesControls: boolean): void;
  /** The step a window press made due, once (keys.ts takes it as a picture step when the controls have hidden). */
  takeStep(): Direction | null;
  /** Whether this React Native key event belongs to a window press (ordinary routing and idle skip it). */
  swallows(event: KeyEvent): boolean;
  /** The picture was granted focus: no more presses join the window. */
  granted(): void;
  /** The hand-off ended otherwise: the window and its presses still down go. */
  abandoned(): void;
}

export function backSteps(): BackSteps {
  let open = false;
  let presses: WindowPress[] = [];
  let due: Direction | null = null;
  const decided = new WeakMap<object, boolean>();
  const drop = (press: WindowPress) => { presses = presses.filter(p => p !== press); };

  return {
    fact(fact, backHidesControls) {
      // A press end: an earlier press that ended with its key event never come stops waiting for it.
      if (fact.phase === 'ended') presses = presses.filter(p => !p.ended || p.id === fact.id);
      if (fact.type === 'menu') {
        if (fact.phase === 'ended' && backHidesControls) open = true;
        return;
      }
      const dir = fact.type === 'left' || fact.type === 'right' ? direction(fact.type) : null;
      const press = presses.find(p => p.id === fact.id);
      if (fact.phase === 'began') {
        if (open && dir !== null && !UNKNOWN_ORIGINS.has(fact.origin)) {
          presses.push({ id: fact.id, direction: dir, long: false, matched: false, ended: false });
        }
        return;
      }
      if (!press) return;
      if (fact.phase !== 'ended') { drop(press); return; }
      press.ended = true;
      if (press.matched || press.long) drop(press);
      if (!press.long) due = press.direction;
    },
    takeStep() {
      const step = due;
      due = null;
      return step;
    },
    swallows(event) {
      const known = decided.get(event);
      if (known !== undefined) return known;
      let swallow = false;
      const dir = direction(event.eventType);
      const long = event.eventType === 'longLeft' || event.eventType === 'longRight';
      if (dir !== null && long) {
        for (const press of presses) if (press.direction === dir && !press.ended) press.long = true;
      } else if (dir !== null && event.eventKeyAction === 1) {
        const press = presses.find(p => p.direction === dir && !p.matched && !p.long);
        if (press) {
          swallow = true;
          press.matched = true;
          if (press.ended) drop(press);
        }
      }
      decided.set(event, swallow);
      return swallow;
    },
    granted() { open = false; },
    // A press that already stepped keeps its key event swallowed; the rest go back to ordinary routing.
    abandoned() { open = false; due = null; presses = presses.filter(p => p.ended && !p.matched && !p.long); },
  };
}

let shared: BackSteps | null = null;
/** The player's one window (keys.ts feeds it facts and key events, chrome.tsx the hand-off's end, idle.ts asks). */
export function playerBackSteps(): BackSteps {
  shared ??= backSteps();
  return shared;
}

/** The key event a window step is routed as: the same direction, completed, on the picture. */
export function windowStepEvent(direction: Direction): { eventType: 'left' | 'right'; eventKeyAction: 1; focus: string } {
  return { eventType: direction > 0 ? 'right' : 'left', eventKeyAction: 1, focus: PICTURE_TEST_ID };
}
