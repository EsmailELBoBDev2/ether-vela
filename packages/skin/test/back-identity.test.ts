import { expect, test } from 'bun:test';
import { backHolds, SAME_PRESS_MS } from '../src/back-holds';
import { handOff } from '../src/widgets/player/hand-off';

/**
 * Apple TV, the watch route over a page: each Menu press inside the player's scope is a `began` fact the
 * player passes on (menuPress), then its deliveries: the native stack's removal (N), prevented while Back is
 * held and handed to fromNavigation, and, where the host has one, the hardware Back event (H). The route
 * pops once when its removal is not prevented, or when fromNavigation answers that nothing took the press
 * (the route's own close). The player's controls hold Back while they are up; Back starts the hand-off to
 * the picture, which hides them on the grant.
 */
function watchRoute() {
  const listeners = new Set<() => boolean>();
  let clock = 0;
  const holds = backHolds({
    listen: handler => { listeners.add(handler); return () => listeners.delete(handler); },
    now: () => clock, later: () => 0, cancel: () => {},
  });
  let pops = 0;
  let state = { hiding: false };
  let visible = true;
  const actions: string[] = [];
  let release: (() => void) | null = null;
  const hideControls = () => {
    const step = handOff(state, { type: 'back', laidOut: true, waits: true });
    state = { hiding: step.hiding };
    if (step.exit) { actions.push('exit'); return false; }
    actions.push(step.hide ? 'hide' : 'hand-off');
    return true;
  };
  const showControls = () => {
    visible = true;
    release = holds.hold(() => hideControls());
  };
  const granted = () => {
    const step = handOff(state, { type: 'outcome', target: 'player-stage-input', outcome: 'granted' });
    state = { hiding: step.hiding };
    if (step.hide) { visible = false; release?.(); release = null; }
  };
  const N = () => {
    if (!holds.held()) { pops += 1; return; }
    if (!holds.fromNavigation()) pops += 1;
  };
  const H = () => { for (const handler of [...listeners].reverse()) if (handler()) return; };
  let id = 0;
  const press = () => { id += 1; holds.menuPress(id); return id; };
  showControls();
  return { holds, N, H, press, granted, pops: () => pops, actions, visible: () => visible, wait: (ms: number) => { clock += ms; } };
}

for (const gap of [200, 300, 400]) {
  test(`two Backs ${gap} ms apart, each delivered as a removal only: the first hands off, the second exits once (before the grant)`, () => {
    const r = watchRoute();
    r.press(); r.N();
    r.wait(gap);
    r.press(); r.N();
    expect(r.actions).toEqual(['hand-off', 'exit']);
    expect(r.pops()).toBe(1);
  });

  test(`two Backs ${gap} ms apart, removal only: the second after the grant exits once`, () => {
    const r = watchRoute();
    r.press(); r.N();
    r.granted();
    expect(r.visible()).toBe(false);
    r.wait(gap);
    r.press(); r.N();
    expect(r.actions).toEqual(['hand-off']);
    expect(r.pops()).toBe(1);
  });

  for (const order of ['HN', 'NH'] as const) {
    test(`two Backs ${gap} ms apart, each delivered twice (${order}): one action per press, one pop`, () => {
      const r = watchRoute();
      const deliver = () => { for (const c of order) (c === 'H' ? r.H : r.N)(); };
      r.press(); deliver();
      r.wait(gap);
      r.press(); deliver();
      expect(r.actions).toEqual(['hand-off', 'exit']);
      expect(r.pops()).toBe(1);
      // And with the grant between the two presses.
      const s = watchRoute();
      s.press(); for (const c of order) (c === 'H' ? s.H : s.N)();
      s.granted();
      s.wait(gap);
      s.press(); for (const c of order) (c === 'H' ? s.H : s.N)();
      expect(s.actions).toEqual(['hand-off']);
      expect(s.pops()).toBe(1);
    });
  }
}

test('one Back delivered twice is one action and no pop; the controls hide on the grant', () => {
  for (const order of ['HN', 'NH', 'N'] as const) {
    const r = watchRoute();
    r.press();
    for (const c of order) (c === 'H' ? r.H : r.N)();
    r.granted();
    expect(r.actions).toEqual(['hand-off']);
    expect(r.pops()).toBe(0);
    expect(r.visible()).toBe(false);
  }
});

test('a Back handled by its hardware event keeps the route held until its own removal arrives, then lets it go', () => {
  const r = watchRoute();
  r.press(); r.H();
  r.granted();
  // The controls are hidden (no hold), but this press's removal is still to come: it must not pop.
  expect(r.holds.held()).toBe(true);
  r.N();
  expect(r.pops()).toBe(0);
  // Held now only by the time rule's window, which a recorded press passes through (above).
  r.wait(SAME_PRESS_MS);
  expect(r.holds.held()).toBe(false);
});

test('a second removal for a press that already had one is not that press: it is unidentified (the time rule)', () => {
  const r = watchRoute();
  r.press(); r.N();
  // Unidentified, and within SAME_PRESS_MS of the handled press: taken for it, as today.
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.pops()).toBe(0);
});

test('two quick presses whose first removal comes late (M1 M2 N1 N2): two actions, the second the exit, one pop', () => {
  const r = watchRoute();
  r.press();
  r.wait(200);
  r.press();
  r.N(); r.N();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.pops()).toBe(1);
});

test('a Menu cancelled before its end (no removal ever) is no press: the next one\'s removal is its own', () => {
  const r = watchRoute();
  const first = r.press();
  r.holds.menuGone(first);
  r.press(); r.N();
  r.wait(200);
  r.press(); r.N();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.pops()).toBe(1);
});

test('a Menu that began while the route was not held is no press (its removal pops by itself)', () => {
  const r = watchRoute();
  r.press(); r.N(); r.granted();
  r.wait(SAME_PRESS_MS + 10);
  expect(r.holds.held()).toBe(false);
  r.press();
  // Not prevented: the native stack pops; nothing was recorded to swallow a later removal.
  r.N();
  expect(r.pops()).toBe(1);
  expect(r.actions).toEqual(['hand-off']);
});

test('a Menu handled in a modal (no fact), then a Menu in the player: the removal is the player\'s press', () => {
  const r = watchRoute();
  // The info card's Menu: no fact, no removal of the watch route.
  r.press(); r.N();
  expect(r.actions).toEqual(['hand-off']);
});

test('a removal with no press keeps today\'s rule, and a single held Back is one press', () => {
  const r = watchRoute();
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  const s = watchRoute();
  s.press();
  s.wait(800);
  s.N();
  expect(s.actions).toEqual(['hand-off']);
  expect(s.pops()).toBe(0);
});

test('without press facts (other hosts, a Menu outside the player) the time rule is unchanged', () => {
  const r = watchRoute();
  r.N();
  r.wait(SAME_PRESS_MS - 100);
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  r.wait(200);
  // Past the window: a distinct Back during the hand-off exits (the screen closes once).
  r.N();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.pops()).toBe(1);
});

test('the player leaving the front forgets its presses: later deliveries are unidentified', () => {
  const r = watchRoute();
  r.press();
  r.holds.forgetPresses();
  r.N();
  r.N();
  expect(r.actions).toEqual(['hand-off']);
});
