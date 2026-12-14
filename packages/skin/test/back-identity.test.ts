import { expect, test } from 'bun:test';
import { backHolds, SAME_PRESS_MS } from '../src/back-holds';
import { handOff } from '../src/widgets/player/hand-off';

/**
 * Apple TV, the watch route pushed over a page, hosting the player's scoped Back (back-holds.ts). Each Menu
 * press is a completed fact of the player's scope (keys.ts hands it to menuCompleted), and may also reach
 * JavaScript as:
 * - the native stack's removal of the route (N, a POP), prevented while the route prevents removal and
 *   handed to fromNavigation; once the route is gone, a late removal names a route that is no longer in the
 *   stack and the router ignores it;
 * - the hardware Back event (H), which exists only for a press that ended while the menu key was enabled
 *   (React Native's Menu recognizer is on the view only then), and reaches the Back listeners; one no
 *   listener takes falls through to the router's goBack: a removal of the route while it is there,
 *   otherwise a pop of the page under it.
 * The route closes itself through the screen's `exit` (one pop, its player torn down now or on `teardown()`).
 * The player's controls hold Back while they are up; Back starts the hand-off to the picture, which hides
 * them on the grant. The page under the route registers its own route hold once the route has gone (as a
 * section page regaining focus does). Timers run in `wait`.
 */
function watchRoute(options: { teardown?: 'now' | 'later'; hosted?: boolean; facts?: boolean } = {}) {
  const hosted = options.hosted !== false;
  const facts = options.facts !== false;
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
  let pops = 0;
  let popsUnder = 0;
  let closes = 0;
  let passes = 0;
  let removalsHeard = 0;
  let state = { hiding: false };
  let visible = true;
  const actions: string[] = [];
  let release: (() => void) | null = null;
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
  let releasePlayer = facts ? holds.player('front', () => { removalsHeard += 1; }) : () => {};
  let releaseScreen: () => void = () => {};
  let pageHold: (() => void) | null = null;
  const pageUnder = () => {
    // The section page under the route takes Back again (its own route hold) once the route has gone.
    pageHold = holds.hold(() => { popsUnder += 1; return true; }, { route: true });
  };
  const teardown = () => { releasePlayer(); releasePlayer = () => {}; release?.(); release = null; };
  const pop = () => {
    if (routeThere) { routeThere = false; pops += 1; releaseScreen(); } else popsUnder += 1;
  };
  const close = () => {
    closes += 1;
    pop();
    if (options.teardown !== 'later') teardown();
  };
  if (hosted) releaseScreen = holds.screen(close);
  /** A removal of the route: the native stack's on Menu (a POP), or another action (a replace). */
  const removal = (kind: 'pop' | 'replace' = 'pop') => {
    // Gone already: the late removal names a route the stack no longer has, and the router ignores it.
    if (!routeThere) return;
    if (!holds.held() && !holds.scoped()) { pop(); return; }
    if (holds.fromNavigation(kind === 'pop') === 'pass') { passes += 1; pop(); }
  };
  /** Press ids and whether the menu key was on when each ended (so whether it has a hardware event at all). */
  const keyAtEnd = new Map<number, boolean>();
  /** A hardware event already on its way (sent before the key went off, as playback started). */
  const inFlightH = () => {
    if ([...listeners].reverse().some(handler => handler())) return;
    if (routeThere) removal(); else popsUnder += 1;
  };
  const H = (id: number) => {
    if (!keyAtEnd.get(id)) return false;
    if ([...listeners].reverse().some(handler => handler())) return true;
    if (routeThere) removal(); else popsUnder += 1;
    return true;
  };
  let id = 0;
  /** A Menu press begins in the player and ends (a tap); its completed fact goes to the scoped Back. */
  const press = () => {
    id += 1;
    keyAtEnd.set(id, menuKey);
    if (facts) holds.menuCompleted('front', id);
    return id;
  };
  /** A Menu press that began in the player and was cancelled: no completed fact. */
  const cancelled = () => { id += 1; keyAtEnd.set(id, false); return id; };
  return {
    holds, N: () => removal(), replace: () => removal('replace'), H, inFlightH, press, cancelled, granted, wait, teardown, pageUnder,
    hearFact: (pressId: number) => holds.menuCompleted('front', pressId),
    pops: () => pops, popsUnder: () => popsUnder, closes: () => closes, passes: () => passes,
    removalsHeard: () => removalsHeard,
    actions, visible: () => visible, menuKey: () => menuKey, routeThere: () => routeThere,
    pageHold: () => pageHold,
  };
}

test('the scoped path keeps the menu key off, so a Menu press during playback has no hardware event', () => {
  const r = watchRoute();
  // The controls hold Back, which turns the key on elsewhere; the scoped player keeps it off.
  expect(r.holds.scoped()).toBe(true);
  expect(r.menuKey()).toBe(false);
  const one = r.press();
  expect(r.H(one)).toBe(false);
  expect(r.actions).toEqual(['hand-off']);
});

test('missing removal: Menu 1 with no removal, Menu 2 at +250 ms with its removal, exits once', () => {
  for (const grant of [false, true]) {
    const r = watchRoute();
    r.press();
    if (grant) r.granted();
    r.wait(250);
    r.press(); r.N();
    expect(r.actions).toEqual(['hand-off', ...(grant ? [] : ['exit'])]);
    expect(r.closes()).toBe(1);
    expect(r.pops()).toBe(1);
    expect(r.popsUnder()).toBe(0);
  }
});

test('the review probe: Menu 1 delivered by a hardware event, no removal, then Menu 2 at +250 ms with its removal: closes once', () => {
  // A hardware event already on its way when the key went off is consumed; each press's fact acts.
  const r = watchRoute();
  r.press(); r.inFlightH();
  expect(r.actions).toEqual(['hand-off']);
  r.wait(250);
  r.press(); r.N();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.closes()).toBe(1);
  expect(r.pops()).toBe(1);
  expect(r.popsUnder()).toBe(0);
});

test('a late hardware delivery after teardown does not reach the page underneath', () => {
  for (const teardown of ['now', 'later'] as const) {
    const r = watchRoute({ teardown });
    r.press(); r.N();
    r.wait(250);
    const exit = r.press();
    expect(r.closes()).toBe(1);
    if (teardown === 'later') r.teardown();
    // The page under the route holds Back again, so the menu key is back on.
    r.pageUnder();
    expect(r.menuKey()).toBe(true);
    // The exiting press ended while the key was off: no hardware event of it exists to arrive late.
    expect(r.H(exit)).toBe(false);
    // Its late removal names the closed route and does nothing either.
    r.N();
    expect(r.pops()).toBe(1);
    expect(r.popsUnder()).toBe(0);
    // A real next press on the page is its own.
    const next = r.press();
    expect(r.H(next)).toBe(true);
    expect(r.popsUnder()).toBe(1);
  }
});

// Both arrival orders of each press's fact and removal, across a second press, before or after the grant:
// one hand-off, one exit, one pop. Duplicate deliveries of either kind are consumed.
for (const gap of [200, 300, 400]) {
  for (const first of ['FN', 'NF'] as const) {
    for (const second of ['FN', 'NF', 'NFN', 'FNF'] as const) {
      for (const grant of [false, true]) {
        test(`Back, Back ${gap} ms apart, first ${first}, second ${second}, ${grant ? 'after' : 'before'} the grant: one exit, one pop`, () => {
          const r = watchRoute({ teardown: 'later' });
          const deliver = (id: number, order: string) => {
            for (const c of order) {
              if (c === 'N') r.N(); else r.hearFact(id);
            }
          };
          deliver(1, first);
          if (grant) r.granted();
          r.wait(gap);
          deliver(2, second);
          expect(r.actions).toEqual(grant ? ['hand-off'] : ['hand-off', 'exit']);
          expect(r.closes()).toBe(1);
          expect(r.pops()).toBe(1);
          expect(r.popsUnder()).toBe(0);
        });
      }
    }
  }
}

test('a completed press heard twice acts once, and a press after the exit does nothing', () => {
  const r = watchRoute({ teardown: 'later' });
  expect(r.hearFact(1)).toBe('taken');
  expect(r.hearFact(1)).toBe('none');
  expect(r.actions).toEqual(['hand-off']);
  expect(r.hearFact(2)).toBe('exit');
  expect(r.hearFact(3)).toBe('none');
  expect(r.closes()).toBe(1);
});

test('a cancelled Menu does nothing; the next completed press is the first Back', () => {
  const r = watchRoute();
  r.cancelled();
  // Its removal, if the native stack made one, is consumed.
  r.N();
  expect(r.actions).toEqual([]);
  expect(r.pops()).toBe(0);
  r.press(); r.N();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.pops()).toBe(0);
});

test('one press: a removal, then its fact (the fact late) still hands off once and pops nothing', () => {
  const r = watchRoute();
  r.N();
  expect(r.removalsHeard()).toBe(1);
  expect(r.actions).toEqual([]);
  r.press();
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  r.granted();
  expect(r.visible()).toBe(false);
  expect(r.pops()).toBe(0);
});

test('a single held Back far from any other is one hide, however late its removal comes', () => {
  const r = watchRoute();
  r.press();
  r.granted();
  r.wait(SAME_PRESS_MS * 3);
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.pops()).toBe(0);
});

test('a removal that is no Back passes on the scoped path when nothing holds Back', () => {
  const r = watchRoute();
  r.press(); r.granted();
  r.wait(SAME_PRESS_MS + 10);
  expect(r.holds.held()).toBe(false);
  r.replace();
  expect(r.passes()).toBe(1);
  expect(r.pops()).toBe(1);
});

test('unscoped (the route at the root of its stack): hardware Back keeps the time rule, and the menu key is on', () => {
  const r = watchRoute({ hosted: false });
  expect(r.holds.scoped()).toBe(false);
  expect(r.menuKey()).toBe(true);
  const one = r.press();
  expect(r.actions).toEqual([]);
  // The hardware event acts: the hold takes it as an unidentified press.
  expect(r.H(one)).toBe(true);
  expect(r.actions).toEqual(['hand-off']);
  // A quick second hardware Back is its own press (a host that sends only this event), and hides the old way.
  r.wait(200);
  const two = r.press();
  expect(r.H(two)).toBe(true);
  expect(r.actions).toEqual(['hand-off', 'hide']);
  expect(r.closes()).toBe(0);
});

test('unscoped (a host without press facts): the removal goes to the holds by the time rule, and never exits', () => {
  const r = watchRoute({ facts: false });
  expect(r.holds.scoped()).toBe(false);
  r.N();
  // The same press reaching JavaScript again right after is not handled twice.
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  r.wait(SAME_PRESS_MS + 10);
  r.N();
  expect(r.actions).toEqual(['hand-off', 'hide']);
  expect(r.closes()).toBe(0);
});

test('the scoped path belongs to the newest player in front: a rear player going away leaves it', () => {
  const r = watchRoute();
  const rear = r.holds.player('rear');
  expect(r.hearFact(1)).toBe('none');
  rear();
  expect(r.hearFact(1)).toBe('taken');
  expect(r.actions).toEqual(['hand-off']);
});
