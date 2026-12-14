import { expect, test } from 'bun:test';
import { backHolds } from '../src/back-holds';
import { backSteps, HOLD_MS } from '../src/widgets/player/back-steps';
import { handOff } from '../src/widgets/player/hand-off';
import type { PlayerPressFact } from '../src/tv-focus';

/**
 * The Back, arrow hand-off on Apple TV's scoped path, wired as keys.ts and chrome.tsx do: each press fact goes
 * to the player's window first (steps.fact), then a Menu fact goes to the player's ScopedPlayer (began,
 * completed, lost), whose hold starts the hand-off to the picture, and the window hears what it did
 * (menuActed). The native removal of the route goes to fromNavigation. The picture's focus request goes
 * through the hand-off reducer: declined while a press is down (the hand-off keeps waiting), granted (the
 * controls hide), and then the window's steps are taken. Routing is simulated here: a key event the window
 * does not swallow is a seek when the controls are hidden or it came from the picture, and navigation
 * otherwise. Key events name the focused control they came from, as React Native's do on Apple TV.
 */
function player(options: { scoped?: boolean } = {}) {
  let clock = 0;
  let timers: { at: number; fire: () => void }[] = [];
  const later = (fire: () => void, ms: number) => { const timer = { at: clock + ms, fire }; timers.push(timer); return timer; };
  const cancel = (timer: unknown) => { timers = timers.filter(t => t !== timer); };
  const wait = (ms: number) => {
    const until = clock + ms;
    for (;;) {
      const due = timers.filter(t => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter(t => t !== due);
      clock = due.at;
      due.fire();
    }
    clock = until;
  };
  const holds = backHolds({ listen: () => () => {}, now: () => clock, later, cancel });
  const steps = backSteps({ later, cancel });
  const seeks: number[] = [];
  const navigation: string[] = [];
  const other: string[] = [];
  let visible = true;
  let closes = 0;
  let state = { hiding: false };
  let release: (() => void) | null = holds.hold(delivery => {
    const step = handOff(state, { type: 'back', laidOut: true, waits: true, identified: delivery.identified });
    state = { hiding: step.hiding };
    if (step.exit) return false;
    if (step.hiding) steps.handOffBegan();
    return true;
  });
  const host = holds.host();
  host.open(() => { closes += 1; });
  const scoped = options.scoped === false ? null : host.player('front');
  const take = () => { for (const d of steps.takeSteps(true, !visible)) seeks.push(d); };
  const route = (event: { eventType: string; eventKeyAction?: number; focus?: string }) => {
    if (event.eventType !== 'left' && event.eventType !== 'right') { other.push(event.eventType); return; }
    if (event.eventKeyAction !== 1) return;
    const dir = event.eventType === 'right' ? 1 : -1;
    if (!visible || event.focus === 'player-stage-input') seeks.push(dir); else navigation.push(event.eventType);
  };
  steps.onRelease(route);
  const fact = (id: number, type: string, phase: PlayerPressFact['phase'], origin = 'player-close') => {
    const f: PlayerPressFact = { id, type, phase, origin, at: clock };
    steps.fact(f, visible);
    // The claim owns every Menu press here: its own fact follows the scope's (generation 1, the same id).
    if (scoped && type === 'menu' && phase !== 'began') {
      const owned = phase === 'ended' ? 'ended' : phase === 'cancelled' ? 'cancelled' : 'interrupted';
      if (scoped.owned({ id, phase: owned, claim: 1 }) !== 'none') steps.menuActed();
    }
    take();
  };
  const answer = (outcome: 'declined' | 'granted') => {
    const step = handOff(state, { type: 'outcome', target: 'player-stage-input', outcome });
    state = { hiding: step.hiding };
    if (step.hide) { steps.granted(); visible = false; release?.(); release = null; }
    take();
  };
  return {
    fact, wait,
    /** An owned Menu press has no removal (the claim skipped it): kept so each sequence reads as captured. */
    removal: () => 'taken' as const,
    key: (eventType: string, eventKeyAction = 1, focus = 'player-close') => {
      const event = { eventType, eventKeyAction, focus };
      if (!steps.swallows(event)) route(event);
    },
    /** The picture's request answered: declined while a press is down (still hiding), or granted. */
    declined: () => { answer('declined'); expect(state.hiding).toBe(true); expect(visible).toBe(true); },
    granted: () => answer('granted'),
    /** The controls come back (activity) after hiding. */
    wake: () => { visible = true; },
    reset: () => steps.reset(),
    abandoned: () => steps.abandoned(),
    steps, seeks, navigation, other, visible: () => visible, closes: () => closes,
  };
}

const back = (p: ReturnType<typeof player>, id = 4) => { p.fact(id, 'menu', 'began'); p.fact(id, 'menu', 'ended'); p.removal(); };

for (const [arrow, sign] of [['right', 1], ['left', -1]] as const) {
  test(`the 04:36:33 trace: Back, ${arrow}, ${arrow} with the Menu fact reaching JavaScript late takes exactly two steps`, () => {
    // Native order: Menu end (press 4), the first arrow begins on Close, the picture request is declined while
    // it is down, it ends, the request is granted, the second arrow on the picture. JavaScript hears the
    // Menu's began and its removal, then the first arrow's key events, and only then the remaining facts.
    const p = player();
    p.fact(4, 'menu', 'began');
    p.removal();
    p.key(arrow, 0);
    p.key(arrow);
    p.fact(4, 'menu', 'ended');
    p.fact(5, arrow, 'began');
    p.declined();
    p.fact(5, arrow, 'ended');
    p.granted();
    p.fact(6, arrow, 'began', 'player-stage-input');
    p.fact(6, arrow, 'ended', 'player-stage-input');
    p.key(arrow, 0, 'player-stage-input');
    p.key(arrow, 1, 'player-stage-input');
    expect(p.seeks).toEqual([sign, sign]);
    expect(p.navigation).toEqual([]);
  });

  test(`the same trace with the facts on time: Back, ${arrow}, ${arrow} takes exactly two steps in every key event order`, () => {
    for (const keyFirst of [false, true]) {
      const p = player();
      back(p);
      p.fact(5, arrow, 'began');
      p.declined();
      if (keyFirst) p.key(arrow);
      p.fact(5, arrow, 'ended');
      if (!keyFirst) p.key(arrow);
      p.granted();
      p.fact(6, arrow, 'began', 'player-stage-input');
      p.fact(6, arrow, 'ended', 'player-stage-input');
      p.key(arrow, 1, 'player-stage-input');
      expect(p.seeks).toEqual([sign, sign]);
    }
  });

  test(`a ${arrow} that began while Menu was still down stays navigation`, () => {
    for (const removalFirst of [false, true]) {
      const p = player();
      p.fact(4, 'menu', 'began');
      p.fact(5, arrow, 'began');
      if (removalFirst) p.removal();
      p.fact(4, 'menu', 'ended');
      if (!removalFirst) p.removal();
      p.declined();
      p.fact(5, arrow, 'ended');
      p.key(arrow);
      p.granted();
      expect(p.seeks).toEqual([]);
      expect(p.navigation).toEqual([arrow]);
    }
  });

  test(`a cancelled ${arrow} in the hand-off seeks nothing`, () => {
    const p = player();
    back(p);
    p.fact(5, arrow, 'began');
    p.declined();
    p.fact(5, arrow, 'cancelled');
    p.granted();
    expect(p.seeks).toEqual([]);
    expect(p.navigation).toEqual([]);
  });
}

test('a key event of a press outside the scope, while Menu is down, goes to ordinary routing once the window is resolved', () => {
  const p = player();
  p.fact(4, 'menu', 'began');
  p.removal();
  // No fact ever comes for this press: held while the answer is open, then let go once, at the grant, before
  // the controls hide (chrome.tsx tells the window first), so it is routed as the navigation it was.
  p.key('right');
  expect(p.navigation).toEqual([]);
  p.fact(4, 'menu', 'ended');
  p.granted();
  expect(p.seeks).toEqual([]);
  expect(p.navigation).toEqual(['right']);
});

// The reviews' sequences.
test('an ordinary Back leaves nothing waiting: the Menu end, its removal, the grant, then a Right with no fact routes at once', () => {
  const p = player();
  back(p);
  p.granted();
  // A press outside the scope (the info card's, for one): no fact, and nothing holds it.
  p.key('right', 1, 'info-card');
  expect(p.seeks).toEqual([1]);
  expect(p.navigation).toEqual([]);
  expect(p.steps.swallows({ eventType: 'select', eventKeyAction: 1 })).toBe(false);
});

test('Back, open Info, Right twice in the card, close it, the controls idle out, Back: no stale Right seeks', () => {
  const p = player();
  back(p);
  p.granted();
  // The card handles its own presses and Menu: no facts reach the scope. Its key events pass through.
  p.key('right', 1, 'info-card');
  p.key('right', 1, 'info-card');
  const before = p.seeks.length;
  p.wait(HOLD_MS * 4);
  // Back again, then the grant: nothing is released late.
  p.wake();
  back(p, 9);
  p.granted();
  p.wait(HOLD_MS * 4);
  expect(p.seeks.length).toBe(before);
});

test('a Menu end, its removal, the grant, then an unmatched Right: it is not held, and a later picture Right is its own', () => {
  const p = player();
  p.fact(4, 'menu', 'began');
  p.fact(4, 'menu', 'ended');
  p.removal();
  p.granted();
  p.key('right', 1, 'player-close');
  expect(p.navigation).toEqual([]);
  expect(p.seeks).toEqual([1]);
  p.fact(7, 'right', 'began', 'player-stage-input');
  p.fact(7, 'right', 'ended', 'player-stage-input');
  p.key('right', 1, 'player-stage-input');
  expect(p.seeks).toEqual([1, 1]);
});

test('two window Rights completed before either key event, then the grant: two steps, both key events swallowed', () => {
  const p = player();
  back(p);
  p.fact(5, 'right', 'began', 'player-close');
  p.fact(5, 'right', 'ended', 'player-close');
  p.fact(6, 'right', 'began', 'player-close');
  p.fact(6, 'right', 'ended', 'player-close');
  p.granted();
  p.key('right', 1, 'player-close');
  p.key('right', 1, 'player-close');
  expect(p.seeks).toEqual([1, 1]);
  expect(p.navigation).toEqual([]);
});

test('arrow presses that move focus on the controls leave no key event and nothing that later skips the hold', () => {
  const p = player();
  // Right on Play moves focus (no key event); Right on Close is the last control (a key event).
  p.wake();
  p.fact(1, 'right', 'began', 'player-play');
  p.fact(1, 'right', 'ended', 'player-play');
  p.fact(2, 'right', 'began', 'player-close');
  p.fact(2, 'right', 'ended', 'player-close');
  p.key('right', 1, 'player-close');
  expect(p.navigation).toEqual(['right']);
  // Back, and a window Right on Close whose key event comes before its facts: held, then swallowed.
  back(p);
  p.key('right', 1, 'player-close');
  p.fact(5, 'right', 'began', 'player-close');
  p.fact(5, 'right', 'ended', 'player-close');
  p.granted();
  expect(p.seeks).toEqual([1]);
  expect(p.navigation).toEqual(['right']);
});

test('held key events go back in arrival order, whatever their kind, and play/pause waits its turn', () => {
  const p = player();
  p.fact(4, 'menu', 'began');
  p.key('left', 1, 'player-play');
  p.key('playPause', 1, 'player-play');
  p.key('right', 1, 'player-play');
  expect(p.other).toEqual([]);
  p.fact(4, 'menu', 'cancelled');
  // Nothing opened a window, and nothing is anyone's: all three go back, in order.
  expect(p.navigation).toEqual(['left', 'right']);
  expect(p.other).toEqual(['playPause']);
});

test('every hold is bound: with no grant and no fact, held key events go back in order after HOLD_MS', () => {
  const p = player();
  back(p);
  p.key('right', 1, 'player-close');
  p.key('select', 1, 'player-close');
  expect(p.navigation).toEqual([]);
  p.wait(HOLD_MS - 1);
  expect(p.navigation).toEqual([]);
  p.wait(1);
  expect(p.navigation).toEqual(['right']);
  expect(p.other).toEqual(['select']);
});

test('abandoned and reset let held key events go at once', () => {
  for (const end of ['abandoned', 'reset'] as const) {
    const p = player();
    back(p);
    p.key('right', 1, 'player-close');
    p[end]();
    expect(p.navigation).toEqual(['right']);
  }
});

test('the reducer alone (no scoped Back, the route at the root): hand-off begun before its Menu end still steps once', () => {
  // The maintainer's probe: hand-off start, Menu end, Right from Close, grant.
  const b = backSteps();
  b.handOffBegan();
  b.fact({ id: 1, type: 'menu', phase: 'began', origin: 'player-close', at: 0 }, true);
  b.fact({ id: 1, type: 'menu', phase: 'ended', origin: 'player-close', at: 1 }, true);
  b.fact({ id: 2, type: 'right', phase: 'began', origin: 'player-close', at: 2 }, true);
  b.fact({ id: 2, type: 'right', phase: 'ended', origin: 'player-close', at: 3 }, true);
  expect(b.swallows({ eventType: 'right', eventKeyAction: 1, focus: 'player-close' })).toBe(true);
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([1]);
});

test('a press outside the window that left no key event is forgotten when the answer closes, so a later window press on that control is its own', () => {
  const p = player();
  // Right on Play while Menu is down moves focus (no key event); the Menu press is cancelled.
  p.fact(3, 'menu', 'began');
  p.fact(4, 'right', 'began', 'player-play');
  p.fact(4, 'right', 'ended', 'player-play');
  p.fact(3, 'menu', 'cancelled');
  // Back, then a window Right on Play whose key event comes before its end.
  back(p, 5);
  p.fact(6, 'right', 'began', 'player-play');
  p.key('right', 1, 'player-play');
  p.fact(6, 'right', 'ended', 'player-play');
  p.granted();
  expect(p.seeks).toEqual([1]);
  expect(p.navigation).toEqual([]);
});

test('a window Right that moves focus names the control it moved to: still the window\'s, one step and no navigation', () => {
  // Seen on the simulator: Right began on the toggle, focus moved to the next control, and the key event
  // named that control.
  for (const keyFirst of [false, true]) {
    const p = player();
    back(p);
    p.fact(5, 'right', 'began', 'player-toggle');
    if (keyFirst) p.key('right', 1, 'player-back-10');
    p.fact(5, 'right', 'ended', 'player-toggle');
    if (!keyFirst) p.key('right', 1, 'player-back-10');
    p.granted();
    p.fact(6, 'right', 'began', 'player-stage-input');
    p.fact(6, 'right', 'ended', 'player-stage-input');
    p.key('right', 1, 'player-stage-input');
    expect(p.seeks).toEqual([1, 1]);
    expect(p.navigation).toEqual([]);
  }
});

test('a window press whose key event never comes stops waiting for it after HOLD_MS', () => {
  const p = player();
  back(p);
  p.fact(5, 'right', 'began', 'player-play');
  p.fact(5, 'right', 'ended', 'player-play');
  p.granted();
  p.wait(HOLD_MS);
  // The controls are back; a Right on them is navigation, not the old press's.
  p.wake();
  p.key('right', 1, 'player-close');
  expect(p.seeks).toEqual([1]);
  expect(p.navigation).toEqual(['right']);
});

test('a recognizer reset (no press id) ends the Menu press down every time it comes', () => {
  const p = player();
  for (const id of [4, 6]) {
    p.fact(id, 'menu', 'began');
    p.fact(0, 'none', 'reset', 'none');
    p.key('right', 1, 'player-play');
  }
  expect(p.navigation).toEqual(['right', 'right']);
});

test('a window press whose key event names no known control (none) is still the window\'s', () => {
  const p = player();
  back(p);
  p.fact(5, 'right', 'began', 'player-close');
  p.key('right', 1, 'none');
  p.fact(5, 'right', 'ended', 'player-close');
  p.granted();
  expect(p.seeks).toEqual([1]);
  expect(p.navigation).toEqual([]);
});
