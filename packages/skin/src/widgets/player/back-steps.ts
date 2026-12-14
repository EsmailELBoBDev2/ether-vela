// The Back hand-off's steps, on a host that reports press facts (Apple TV). Pure.
//
// Back with the controls up keeps them, mounted and focusable, until the picture is granted focus
// (hand-off.ts). A Left or Right that begins on one of those controls in that window and ends normally
// is the first step, as if it had begun on the picture (the maintainer's ruling on #160: Back, Right, Right
// from 0:31 gives 0:51). The window is bound by the scope's facts in delivered order, which is the native
// order of the presses, never by time: it opens at a Menu end that hides the controls (the chrome's Back
// action is `controls` then) and takes presses that begin after it, on a control (not the picture, whose
// presses step already, and not an unknown origin), until the picture is granted or the hand-off is
// abandoned. A Left or Right that began before the Menu ended (while Menu was still down) is ordinary
// navigation. On the scoped path (back-holds.ts) the Menu end itself carries out the Back, right after the
// window opens (`menuActed`), so the hand-off is known in the same step and its start cannot be lost; a
// window whose Menu end did something else closes there. Elsewhere a window with no hand-off after its Menu
// end closes at the first arrow key event and swallows nothing.
//
// Each window press's own `ended` makes a step due, kept in press order. keys.ts takes them once the
// picture was granted and the controls have hidden, through the ordinary picture step (windowStepEvent:
// the same seek and timeline reveal, the picture kept); one that ends later steps at once while the
// picture is kept, and not at all otherwise. Nothing steps for `cancelled`, `reset`, a press React
// Native turned into a long press, an abandoned hand-off, or after a reset (teardown, a new title, the
// background). A window press's React Native key events, long ones included, are swallowed (keys.ts,
// idle.ts and the timeline all ask, with the same answer), so nothing else steps, repeats or wakes for
// them. The key event and the facts arrive in no fixed order; the event carries no press id, so it is
// matched to the oldest press of its direction not yet matched, a window press (swallowed) or one that
// began outside a window (not swallowed). A completed key event with no press to match while the window is
// unresolved (a scoped Back's removal came and its Menu fact has not, or the window is open and not yet
// granted) is held: the press whose `began` fact comes next for that direction answers for it, and the
// rest are let go, in order, to everyone who asked (onRelease), once the window is resolved.
import type { PlayerPressFact } from '../../tv-focus';
import { PICTURE_TEST_ID } from './remote-actions';

type Direction = -1 | 1;
interface WindowPress { id: number; direction: Direction; long: boolean; matched: boolean; ended: boolean }
export interface KeyEvent { eventType: string; eventKeyAction?: number }
interface OtherPress { id: number; direction: Direction; ended: boolean; matched: boolean }

const UNKNOWN_ORIGINS = new Set(['', 'none', 'player-chrome', PICTURE_TEST_ID]);

function direction(type: string): Direction | null {
  return type === 'right' || type === 'longRight' ? 1 : type === 'left' || type === 'longLeft' ? -1 : null;
}

export interface BackSteps {
  /** A press fact, with whether a Back now hides the controls through the hand-off. */
  fact(fact: PlayerPressFact, backHidesControls: boolean): void;
  /** The Back began its hand-off to the picture (the chrome is hiding); counts only while its window is open. */
  handOffBegan(): void;
  /** The picture was granted focus: no more presses join the window, and its steps may be taken. */
  granted(): void;
  /** The hand-off ended otherwise: the window, its steps and its presses still down go. */
  abandoned(): void;
  /** Teardown, a new title or the background: everything goes. */
  reset(): void;
  /** The scoped Back's removal came for a Menu press whose fact is still on its way: the window is unresolved. */
  menuPending(): void;
  /** The scoped Back acted on the Menu end just heard: a window it did not hand off closes. */
  menuActed(): void;
  /** Whether this React Native key event belongs to a window press (routing, idle and the timeline skip it),
   * or is held until the window is resolved. */
  swallows(event: KeyEvent): boolean;
  /** Hears each held key event that turned out not to be a window press, once, when it is let go. */
  onRelease(listener: (event: KeyEvent) => void): () => void;
  /**
   * The steps to route now, in press order, each once. `eligible`: the player may step (active, nothing
   * else open); not eligible drops them. `ready`: the controls have hidden, or the picture is kept. Before
   * the grant nothing; before the first ready take they wait; after it, a step not ready at once is dropped.
   */
  takeSteps(eligible: boolean, ready: boolean): Direction[];
}

export function backSteps(): BackSteps {
  let open = false;
  let handingOff = false;
  let isGranted = false;
  let taken = false;
  let pending = false;
  let presses: WindowPress[] = [];
  /** Left and Right presses that began outside a window, still waiting for their key event. */
  let others: OtherPress[] = [];
  /** Completed key events held while the window is unresolved, in arrival order. */
  let held: { event: KeyEvent; direction: Direction }[] = [];
  const releaseListeners = new Set<(event: KeyEvent) => void>();
  let steps: { id: number; direction: Direction }[] = [];
  const decided = new WeakMap<object, boolean>();
  // Facts already counted (press id and phase), the latest few: a fact heard twice counts once.
  let heard: string[] = [];
  const drop = (press: WindowPress) => { presses = presses.filter(p => p !== press); };
  // A press that already stepped keeps its key event swallowed; the rest go back to ordinary routing.
  const stepped = () => presses.filter(p => p.ended && !p.matched && !p.long);
  const clear = () => { open = false; handingOff = false; isGranted = false; taken = false; steps = []; };
  const unresolved = () => pending || (open && !isGranted);
  /** Lets the held key events go, in order, once nothing can answer for them any more. */
  const settle = () => {
    if (unresolved() || !held.length) return;
    const out = held;
    held = [];
    for (const { event } of out) {
      decided.set(event, false);
      for (const listener of [...releaseListeners]) listener(event);
    }
  };
  /** A press of `direction` began: a held key event of that direction is its own. */
  const heldFor = (direction: Direction) => {
    const index = held.findIndex(h => h.direction === direction);
    if (index < 0) return null;
    const [entry] = held.splice(index, 1);
    return entry;
  };

  return {
    fact(fact, backHidesControls) {
      const mark = `${fact.id}:${fact.phase}:${fact.type}`;
      if (heard.includes(mark)) return;
      heard = [...heard.slice(-31), mark];
      // A press end: an earlier press that ended with its key event never come stops waiting for it.
      if (fact.phase === 'ended') {
        presses = presses.filter(p => !p.ended || p.id === fact.id);
        others = others.filter(o => !o.ended || o.id === fact.id);
      }
      if (fact.type === 'menu' || fact.id === 0) {
        if (fact.type === 'menu' && fact.phase === 'ended' && backHidesControls) { clear(); presses = stepped(); open = true; }
        if (fact.phase !== 'began') pending = false;
        settle();
        return;
      }
      const dir = fact.type === 'left' || fact.type === 'right' ? direction(fact.type) : null;
      if (dir === null) return;
      if (fact.phase === 'began') {
        const early = heldFor(dir);
        if (open && !UNKNOWN_ORIGINS.has(fact.origin)) {
          presses.push({ id: fact.id, direction: dir, long: false, matched: early !== null, ended: false });
        } else {
          others = [...others.slice(-7), { id: fact.id, direction: dir, ended: false, matched: early !== null }];
          // A held event of a press that began outside the window is ordinary: it goes back now.
          if (early) {
            decided.set(early.event, false);
            for (const listener of [...releaseListeners]) listener(early.event);
          }
        }
        return;
      }
      const other = others.find(o => o.id === fact.id);
      if (other) {
        if (fact.phase !== 'ended' || other.matched) others = others.filter(o => o !== other);
        else other.ended = true;
        return;
      }
      const press = presses.find(p => p.id === fact.id);
      if (!press) return;
      if (fact.phase !== 'ended') { drop(press); return; }
      press.ended = true;
      if (press.matched || press.long) drop(press);
      if (!press.long) steps = [...steps, { id: press.id, direction: press.direction }].sort((a, b) => a.id - b.id);
    },
    menuPending() { pending = true; },
    menuActed() {
      if (open && !handingOff) { clear(); presses = []; }
      settle();
    },
    handOffBegan() { if (open) handingOff = true; },
    granted() {
      if (!handingOff) return;
      open = false;
      isGranted = true;
      settle();
    },
    abandoned() { clear(); presses = stepped(); settle(); },
    reset() { clear(); pending = false; presses = []; others = []; settle(); },
    swallows(event) {
      const known = decided.get(event);
      if (known !== undefined) return known;
      let swallow = false;
      const dir = direction(event.eventType);
      if (dir !== null && open && !handingOff) {
        // The Menu end hid nothing: no window after all, and nothing of it steps later.
        clear();
        presses = [];
        settle();
      }
      const long = event.eventType === 'longLeft' || event.eventType === 'longRight';
      if (dir !== null && long) {
        for (const press of presses) {
          if (press.direction === dir && !press.ended) { press.long = true; swallow = true; }
        }
      } else if (dir !== null && event.eventKeyAction === 1) {
        const press = presses.find(p => p.direction === dir && !p.matched && !p.long);
        const other = others.find(o => o.direction === dir && !o.matched);
        if (press && (!other || press.id < other.id)) {
          swallow = true;
          press.matched = true;
          if (press.ended) drop(press);
        } else if (other) {
          other.matched = true;
          if (other.ended) others = others.filter(o => o !== other);
        } else if (unresolved()) {
          // No press of its own is known yet: held until its fact comes or the window is resolved.
          held.push({ event, direction: dir });
          swallow = true;
        }
      }
      decided.set(event, swallow);
      return swallow;
    },
    onRelease(listener) {
      releaseListeners.add(listener);
      return () => { releaseListeners.delete(listener); };
    },
    takeSteps(eligible, ready) {
      if (!isGranted) return [];
      if (!eligible) { clear(); settle(); return []; }
      if (!ready) {
        if (taken) steps = [];
        return [];
      }
      taken = true;
      const out = steps.map(step => step.direction);
      steps = [];
      return out;
    },
  };
}

/** What keys.ts reads, as it is now, before taking the steps. */
export interface BackStepState {
  active?: boolean;
  visible: boolean;
  menuOpen: boolean;
  infoOpen?: boolean;
  stepBlocked?: boolean;
  liveKey?: unknown;
  liveSteps?: boolean;
  /** The player is elsewhere (playerElsewhere: Up Next, a failure, info, a menu, the route left, ended). */
  elsewhere?(): boolean;
  /** The picture is kept through a timeline reveal (stage-input.ts). */
  pictureKept?(): boolean;
}

export function backStepReadiness(s: BackStepState): { owner: boolean; eligible: boolean; ready: boolean } {
  // A player under another route (inactive) leaves the window to the one in front.
  const owner = s.active !== false;
  const eligible = owner && !s.menuOpen && !s.infoOpen && !s.stepBlocked
    && (!s.liveKey || !!s.liveSteps) && !s.elsewhere?.();
  return { owner, eligible, ready: !s.visible || !!s.pictureKept?.() };
}

/** The player left the front (inactive): its own window goes, so nothing of it is swallowed or steps later.
 * Each mounted player has its own window (player-focus.ts playerRemote): keys.ts feeds it facts and key
 * events and takes its steps, chrome.tsx the hand-off; idle.ts and the timeline ask. */
export function playerActiveChanged(steps: BackSteps, active: boolean): void {
  if (!active) steps.reset();
}

/** The key event a window step is routed as: the same direction, completed, on the picture. */
export function windowStepEvent(direction: Direction): { eventType: 'left' | 'right'; eventKeyAction: 1; focus: string } {
  return { eventType: direction > 0 ? 'right' : 'left', eventKeyAction: 1, focus: PICTURE_TEST_ID };
}
