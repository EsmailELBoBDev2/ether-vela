import { expect, test } from 'bun:test';
import { backHolds, playerMenuPresses, SAME_PRESS_MS, type PlayerMenuFacts } from '../src/back-holds';
import { handOff } from '../src/widgets/player/hand-off';

type Fact = { id: number; type: string; phase: string };

/** A mounted player's facts and background, as its remote gives them to keys.ts. */
function playerFacts(scope: string) {
  const facts = new Set<(fact: Fact) => void>();
  const backgrounds = new Set<() => void>();
  const player: PlayerMenuFacts = {
    scope,
    onPressFact: listener => { facts.add(listener); return () => { facts.delete(listener); }; },
    onBackground: listener => { backgrounds.add(listener); return () => { backgrounds.delete(listener); }; },
  };
  return {
    player,
    emit: (fact: Fact) => { for (const listener of [...facts]) listener(fact); },
    background: () => { for (const listener of [...backgrounds]) listener(); },
  };
}

/**
 * Apple TV, the watch route over a page. Each Menu press inside the player's scope is a `began` fact the
 * player passes on (keys.ts, through playerMenuPresses), then its deliveries: the native stack's removal (N),
 * prevented while Back is held and handed to fromNavigation, and the hardware Back event (H), which reaches
 * JavaScript only while the menu key is enabled (something holds Back) and, when no listener takes it, falls
 * through to the router's own goBack: a removal of the route like N while the route is there, otherwise a pop
 * of the page under it. The route pops once when its removal is not prevented, or when fromNavigation answers
 * `close` (the route's own close, which tears the player down: `teardown: 'later'` keeps it mounted until
 * `teardown()` is called). The player's controls hold Back while they are up; Back starts the hand-off to the
 * picture, which hides them on the grant. Timers run in `wait`.
 */
function watchRoute(options: { teardown?: 'now' | 'later'; routeHold?: boolean } = {}) {
  const listeners = new Set<() => boolean>();
  let clock = 0;
  let timers: { at: number; fire: () => void }[] = [];
  let menuKey = false;
  const holds = backHolds({
    listen: handler => { listeners.add(handler); return () => { listeners.delete(handler); }; },
    menuKey: enabled => { menuKey = enabled; },
    now: () => clock,
    later: (fire, ms) => { const timer = { at: clock + ms, fire }; timers.push(timer); return timer; },
    cancel: timer => { timers = timers.filter(t => t !== timer); },
  });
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
  let routeThere = true;
  let hardware = 0;
  let fallThroughs = 0;
  let pops = 0;
  let popsUnder = 0;
  let closes = 0;
  let state = { hiding: false };
  let visible = true;
  const actions: string[] = [];
  let release: (() => void) | null = null;
  const front = playerFacts('front');
  let inFront = true;
  const presses = playerMenuPresses(holds, front.player, () => inFront);
  const hideControls = (identified: boolean) => {
    const step = handOff(state, { type: 'back', laidOut: true, waits: true, identified });
    state = { hiding: step.hiding };
    if (step.exit) { actions.push('exit'); return false; }
    if (step.hide) { visible = false; release?.(); release = null; }
    actions.push(step.hide ? 'hide' : 'hand-off');
    return true;
  };
  release = holds.hold(delivery => hideControls(delivery.identified));
  const granted = () => {
    const step = handOff(state, { type: 'outcome', target: 'player-stage-input', outcome: 'granted' });
    state = { hiding: step.hiding };
    if (step.hide) { visible = false; release?.(); release = null; }
  };
  const teardown = () => { presses.stop(); release?.(); release = null; };
  const pop = () => {
    if (routeThere) { routeThere = false; pops += 1; } else popsUnder += 1;
  };
  const close = () => {
    closes += 1;
    pop();
    if (options.teardown !== 'later') teardown();
  };
  /** A removal of the route: the native stack's on Menu, or the router's goBack (both pops); `replace`: a
   * programmatic replace of the route, which is no Back. */
  const removal = (kind: 'pop' | 'replace' = 'pop') => {
    if (!routeThere) return;
    if (!holds.held()) { if (kind === 'pop') pop(); return; }
    if (holds.fromNavigation(kind === 'pop') === 'close') close();
  };
  const H = () => {
    if (!menuKey) return;
    hardware += 1;
    if ([...listeners].reverse().some(handler => handler())) return;
    fallThroughs += 1;
    if (routeThere) removal(); else popsUnder += 1;
  };
  // A route-level hold that stays for the route's life (as a route with its own Back does): it keeps the menu
  // key on, so hardware events keep reaching JavaScript after the grant. It closes the route itself.
  if (options.routeHold) holds.hold(() => { if (routeThere) close(); else popsUnder += 1; return true; }, { route: true });
  let id = 0;
  /** A Menu press begins in the player and ends at once (a tap), as on the remote. */
  const press = () => {
    id += 1;
    front.emit({ id, type: 'menu', phase: 'began' });
    front.emit({ id, type: 'menu', phase: 'ended' });
    return id;
  };
  return {
    holds, N: () => removal(), replace: () => removal('replace'), H, press, granted, wait, teardown, front,
    hardware: () => hardware, fallThroughs: () => fallThroughs,
    leaveFront: () => { inFront = false; presses.active(false); },
    pops: () => pops, popsUnder: () => popsUnder, closes: () => closes,
    actions, visible: () => visible, menuKey: () => menuKey,
  };
}

const deliver = (r: ReturnType<typeof watchRoute>, order: string) => { for (const c of order) (c === 'H' ? r.H : r.N)(); };

// Two presses 200-400 ms apart are one hand-off and one exit, exactly one pop, whatever the order and number
// of deliveries of each press, with the second press before or after the grant.
for (const gap of [200, 300, 400]) {
  for (const order of ['N', 'HN', 'NH'] as const) {
    test(`two Backs ${gap} ms apart, each delivered ${order}, the second before the grant: hand-off, then exit, one pop`, () => {
      for (const teardown of ['now', 'later'] as const) {
        const r = watchRoute({ teardown });
        r.press(); deliver(r, order);
        r.wait(gap);
        r.press(); deliver(r, order);
        expect(r.actions).toEqual(['hand-off', 'exit']);
        expect(r.pops()).toBe(1);
        expect(r.popsUnder()).toBe(0);
        expect(r.closes()).toBe(1);
      }
    });

    test(`two Backs ${gap} ms apart, each delivered ${order}, the second after the grant: it leaves, one pop`, () => {
      const r = watchRoute();
      r.press(); deliver(r, order);
      r.granted();
      expect(r.visible()).toBe(false);
      // Nothing holds Back now: tvOS sends Menu to the system, so the second press has no hardware event; its
      // removal is still prevented within the window, nothing takes it, and the route closes itself.
      expect(r.menuKey()).toBe(false);
      r.wait(gap);
      r.press(); deliver(r, order);
      expect(r.actions).toEqual(['hand-off']);
      expect(r.pops()).toBe(1);
      expect(r.popsUnder()).toBe(0);
    });
  }
}

// The same with a route-level hold that keeps the menu key on after the grant, so the second press's hardware
// event is delivered too. The player stays mounted until both deliveries of a press are in (one physical press).
for (const gap of [200, 300, 400]) {
  for (const order of ['HN', 'NH'] as const) {
    for (const grant of [false, true]) {
      test(`a route hold keeps hardware events coming: two Backs ${gap} ms apart, ${order}, ${grant ? 'after' : 'before'} the grant, one pop`, () => {
        const r = watchRoute({ teardown: 'later', routeHold: true });
        r.press(); deliver(r, order);
        if (grant) r.granted();
        expect(r.menuKey()).toBe(true);
        r.wait(gap);
        r.press(); deliver(r, order);
        expect(r.hardware()).toBe(2);
        expect(r.actions).toEqual(grant ? ['hand-off'] : ['hand-off', 'exit']);
        expect(r.pops()).toBe(1);
        expect(r.popsUnder()).toBe(0);
        expect(r.fallThroughs()).toBe(0);
        expect(r.closes()).toBe(1);
      });
    }
  }
}

test('a second removal for a press that already had one is not that press: unidentified, the time rule', () => {
  const r = watchRoute();
  r.press(); r.N();
  // Unidentified, and within SAME_PRESS_MS of the handled press: taken for it, as before.
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.pops()).toBe(0);
  expect(r.closes()).toBe(0);
  // Past the window, a further removal with no press is unidentified too: it never exits.
  r.wait(SAME_PRESS_MS + 10);
  r.N();
  expect(r.actions).toEqual(['hand-off', 'hide']);
  expect(r.closes()).toBe(0);
});

test('a replace is never paired with a press: M1 N1 grant M2 REPLACE N2 closes once, by N2', () => {
  const r = watchRoute();
  r.press(); r.N();
  r.granted();
  r.wait(200);
  r.press();
  r.replace();
  expect(r.closes()).toBe(0);
  r.N();
  expect(r.closes()).toBe(1);
  expect(r.pops()).toBe(1);
});

test('a replace while a press is outstanding leaves the press to its own removal', () => {
  const listeners = new Set<() => boolean>();
  const holds = backHolds({ listen: h => { listeners.add(h); return () => listeners.delete(h); }, now: () => 10_000, later: () => 0, cancel: () => {} });
  const seen: boolean[] = [];
  holds.hold(delivery => { seen.push(delivery.identified); return true; });
  holds.menuPress(1, 'front');
  expect(holds.fromNavigation(false)).toBe('taken');
  expect(holds.fromNavigation(true)).toBe('taken');
  expect(seen).toEqual([false, true]);
});

test('N1 H1 N2 H2: the exit closes once, and the second press\'s hardware event does not fall through to the router', () => {
  const r = watchRoute({ teardown: 'later' });
  r.press(); r.N(); r.H();
  r.wait(250);
  r.press(); r.N();
  expect(r.closes()).toBe(1);
  // H2 arrives before the player is torn down: consumed.
  r.H();
  expect(r.pops()).toBe(1);
  expect(r.popsUnder()).toBe(0);
});

test('H1 N1 H2 N2: the exit is carried out by the second press\'s removal, once', () => {
  const r = watchRoute();
  r.press(); r.H(); r.N();
  r.wait(250);
  r.press(); r.H();
  // H2 is consumed; the controls still hold Back, so N2 is prevented and closes the route.
  expect(r.pops()).toBe(0);
  r.N();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.pops()).toBe(1);
  expect(r.popsUnder()).toBe(0);
});

test('one Back delivered once or twice is one action and no pop; the controls hide on the grant', () => {
  for (const order of ['N', 'HN', 'NH'] as const) {
    const r = watchRoute();
    r.press(); deliver(r, order);
    r.granted();
    expect(r.actions).toEqual(['hand-off']);
    expect(r.pops()).toBe(0);
    expect(r.visible()).toBe(false);
  }
});

test('two quick presses whose first removal comes late (M1 M2 N1 N2): hand-off, then exit, one pop', () => {
  const r = watchRoute();
  r.press();
  r.wait(200);
  r.press();
  r.N(); r.N();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.pops()).toBe(1);
});

test('a Menu cancelled before any delivery is no press: the next one\'s removal is its own', () => {
  const r = watchRoute();
  r.front.emit({ id: 1, type: 'menu', phase: 'began' });
  r.front.emit({ id: 1, type: 'menu', phase: 'cancelled' });
  r.press(); r.N();
  r.wait(200);
  r.press(); r.N();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.pops()).toBe(1);
});

test('a reset drops the player\'s presses not yet removed', () => {
  const r = watchRoute();
  r.press();
  r.front.emit({ id: 0, type: 'none', phase: 'reset' });
  // Unidentified now: the time rule. The first takes the hold; the second, inside the window, is that press.
  r.N(); r.N();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.pops()).toBe(0);
});

test('a Menu that began while Back was not held is no press: its removal pops by itself', () => {
  const r = watchRoute();
  r.press(); r.N(); r.granted();
  r.wait(SAME_PRESS_MS + 10);
  expect(r.holds.held()).toBe(false);
  r.press();
  r.N();
  expect(r.pops()).toBe(1);
  expect(r.actions).toEqual(['hand-off']);
});

test('a removal with no press keeps today\'s rule, and a single held Back is one press', () => {
  const r = watchRoute();
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  const s = watchRoute();
  s.front.emit({ id: 1, type: 'menu', phase: 'began' });
  s.wait(800);
  s.front.emit({ id: 1, type: 'menu', phase: 'ended' });
  s.N();
  expect(s.actions).toEqual(['hand-off']);
  expect(s.pops()).toBe(0);
});

test('without press facts (other hosts, a Menu outside the player) a second Back is never an exit', () => {
  const r = watchRoute();
  r.N();
  r.wait(SAME_PRESS_MS - 100);
  // Inside the window: the same press, nothing more.
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  r.wait(200);
  // Past it: a second Back during the hand-off cannot be told from the first; it hides the old way and the
  // route stays.
  r.N();
  expect(r.actions).toEqual(['hand-off', 'hide']);
  expect(r.pops()).toBe(0);
  expect(r.closes()).toBe(0);
});

test('no recorded fact, removal and hardware event in either order: one press, the hand-off runs, nothing pops', () => {
  for (const order of ['NH', 'HN']) {
    const r = watchRoute();
    // No fact (dropped as not in front, forgotten, or begun while Back was not held).
    deliver(r, order);
    expect(r.actions).toEqual(['hand-off']);
    expect(r.visible()).toBe(true);
    r.granted();
    expect(r.visible()).toBe(false);
    expect(r.pops()).toBe(0);
  }
});

test('a prevented removal that is no press never closes the route (a programmatic one, as router.replace)', () => {
  // The controls up: they take it, as before (the hand-off), and the route stays.
  const r = watchRoute();
  expect(r.holds.fromNavigation()).toBe('taken');
  // A hold that declines it: dropped, the route stays.
  const listeners = new Set<() => boolean>();
  const holds = backHolds({ listen: h => { listeners.add(h); return () => listeners.delete(h); }, now: () => 10_000, later: () => 0, cancel: () => {} });
  holds.hold(() => false);
  expect(holds.fromNavigation()).toBe('dropped');
});

test('an exit leaves no same-press window behind: Back stops being held when the first press\'s window ends', () => {
  const r = watchRoute({ teardown: 'later' });
  // T=0: the first press starts the hand-off; its window runs to T=600, and its release timer is at T=610.
  r.press(); r.N();
  let notified = 0;
  r.holds.subscribe(() => { notified += 1; });
  // T=300: a second press exits (nothing takes it). The controls' hold is still there until teardown.
  r.wait(300);
  r.press(); r.N();
  expect(r.closes()).toBe(1);
  r.teardown();
  notified = 0;
  // T=610: the timer fires, and Back is held by nothing.
  r.wait(310);
  expect(r.holds.held()).toBe(false);
  expect(notified).toBe(1);
});

test('a rear player mounting, leaving the front and going away leaves the front player\'s presses alone', () => {
  const r = watchRoute();
  r.press();
  // Between the front's first press and its removal, a rear player's whole life through its own cleanup path.
  const rear = playerFacts('rear');
  const rearPresses = playerMenuPresses(r.holds, rear.player, () => false);
  rearPresses.active(false);
  rearPresses.stop();
  r.N();
  r.wait(200);
  r.press();
  rearPresses.active(false);
  r.N();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.pops()).toBe(1);
});

test('the front player leaving the front forgets its own presses: later deliveries are unidentified', () => {
  const r = watchRoute();
  r.press();
  r.leaveFront();
  r.N();
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.closes()).toBe(0);
});

test('backgrounding forgets the player\'s presses', () => {
  const r = watchRoute();
  r.press();
  r.front.background();
  r.N(); r.N();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.closes()).toBe(0);
});

test('a fact heard while the player is not in front records nothing', () => {
  const r = watchRoute();
  const rear = playerFacts('rear');
  const rearPresses = playerMenuPresses(r.holds, rear.player, () => false);
  rear.emit({ id: 9, type: 'menu', phase: 'began' });
  r.N(); r.N();
  expect(r.actions).toEqual(['hand-off']);
  rearPresses.stop();
});
