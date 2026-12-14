import { expect, test } from 'bun:test';
import { backHolds, SAME_PRESS_MS } from '../src/back-holds';
import { handOff } from '../src/widgets/player/hand-off';

/**
 * Apple TV, the watch route pushed over a page, hosting its player's scoped Back (back-holds.ts). A Menu
 * press that begins in the player's scope reaches JavaScript as its facts (B began, E ended, C cancelled, R
 * reset), which keys.ts hands to the player's ScopedPlayer, and may also reach it as:
 * - the native stack's removal of the route (N, a POP), prevented while the route prevents removal and
 *   handed to fromNavigation; once the route is gone, a late removal names a route that is no longer in the
 *   stack and the router ignores it;
 * - the hardware Back event (H), which exists only for a press that ended while the menu key was enabled,
 *   and reaches the Back listeners; one no listener takes falls through to the router's goBack: a removal
 *   of the route while it is there, otherwise a pop of the page under it.
 * The scope hears a press begin before its removal reaches JavaScript (measured), so B comes before N. A
 * press outside the scope (focus elsewhere, the scope gone) has no facts at all.
 * The route closes itself through the host's `exit` (one pop, its player torn down now or on `teardown()`).
 * The player's controls hold Back while they are up (unless `hold: false`, as on a failure screen); Back
 * starts the hand-off to the picture, which hides them on the grant. The page under the route registers its
 * own route hold once the route has gone. Timers run in `wait`.
 */
function watchRoute(options: { teardown?: 'now' | 'later'; hosted?: boolean; facts?: boolean; hold?: boolean } = {}) {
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
  if (options.hold !== false) release = holds.hold(delivery => hideControls(delivery.identified));
  const granted = () => {
    const step = handOff(state, { type: 'outcome', target: 'player-stage-input', outcome: 'granted' });
    state = { hiding: step.hiding };
    if (step.hide) { visible = false; release?.(); release = null; }
  };
  const host = holds.host();
  let player = facts ? host.player('front') : null;
  let closeHost: () => void = () => {};
  let pageHold: (() => void) | null = null;
  const pageUnder = () => {
    // The section page under the route takes Back again (its own route hold) once the route has gone.
    pageHold = holds.hold(() => { popsUnder += 1; return true; }, { route: true });
  };
  const teardown = () => { player?.release(); player = null; release?.(); release = null; };
  const pop = () => {
    if (routeThere) { routeThere = false; pops += 1; closeHost(); } else popsUnder += 1;
  };
  const close = () => {
    closes += 1;
    pop();
    if (options.teardown !== 'later') teardown();
  };
  if (hosted) closeHost = host.open(close);
  /** A removal of the route: the native stack's on Menu (a POP), or another action (a replace). */
  const N = (kind: 'pop' | 'replace' = 'pop') => {
    // Gone already: the late removal names a route the stack no longer has, and the router ignores it.
    if (!routeThere) return;
    if (!holds.held() && !host.owns()) { pop(); return; }
    if (holds.fromNavigation(kind === 'pop') === 'pass') { passes += 1; pop(); }
  };
  /** A hardware Back event reaching the listeners (one none takes goes to the router's goBack). */
  const H = () => {
    if ([...listeners].reverse().some(handler => handler())) return;
    if (routeThere) N(); else popsUnder += 1;
  };
  let id = 0;
  const B = () => { id += 1; player?.began(id); return id; };
  const E = (pressId = id) => player?.completed(pressId) ?? 'none';
  /** A whole Menu press in the scope, the menu key off: began, ended, its removal. */
  const press = () => { const pressId = B(); E(pressId); N(); return pressId; };
  return {
    holds, host, N, H, B, E, press, granted, wait, teardown, pageUnder,
    C: (pressId = id) => player?.lost(pressId, 'cancelled'),
    R: (pressId = id) => player?.lost(pressId, 'reset'),
    forget: () => player?.forget(),
    player: () => player,
    closeHost: () => closeHost(),
    pops: () => pops, popsUnder: () => popsUnder, closes: () => closes, passes: () => passes,
    actions, visible: () => visible, menuKey: () => menuKey, routeThere: () => routeThere,
    pageHold: () => pageHold,
  };
}

test('the scoped path keeps the menu key off, and one press hands off once', () => {
  const r = watchRoute();
  expect(r.host.owns()).toBe(true);
  expect(r.menuKey()).toBe(false);
  r.press();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.pops()).toBe(0);
});

test('missing removal: Menu 1 with no removal, Menu 2 at +250 ms with its removal, exits once', () => {
  for (const grant of [false, true]) {
    const r = watchRoute();
    r.B(); r.E();
    if (grant) r.granted();
    r.wait(250);
    r.press();
    expect(r.actions).toEqual(['hand-off', ...(grant ? [] : ['exit'])]);
    expect(r.closes()).toBe(1);
    expect(r.pops()).toBe(1);
    expect(r.popsUnder()).toBe(0);
  }
});

test('the review probe: Menu 1 delivered by a hardware event, no removal, then Menu 2 at +250 ms with its removal: closes once', () => {
  // A hardware event already on its way when the key went off counts for the press it came with.
  const r = watchRoute();
  r.B(); r.E(); r.H();
  expect(r.actions).toEqual(['hand-off']);
  r.wait(250);
  r.press();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.closes()).toBe(1);
  expect(r.pops()).toBe(1);
  expect(r.popsUnder()).toBe(0);
});

test('the exiting press ends with the menu key off, so it has no hardware event; its late removal is ignored', () => {
  // What this shows is narrow: with the key off when the press ended, React Native's Menu recognizer was off
  // the view, so no hardware event of that press exists. A next press on the page is its own.
  for (const teardown of ['now', 'later'] as const) {
    const r = watchRoute({ teardown });
    r.press();
    r.wait(250);
    r.press();
    expect(r.closes()).toBe(1);
    if (teardown === 'later') r.teardown();
    r.pageUnder();
    expect(r.menuKey()).toBe(true);
    r.N();
    expect(r.pops()).toBe(1);
    expect(r.popsUnder()).toBe(0);
    r.H();
    expect(r.popsUnder()).toBe(1);
  }
});

// Both arrival orders of each press's end and removal, with duplicates, across a second press, before or
// after the grant: one hand-off, one exit, one pop.
for (const gap of [200, 300, 400]) {
  for (const first of ['EN', 'NE'] as const) {
    for (const second of ['EN', 'NE', 'NEN', 'ENE'] as const) {
      for (const grant of [false, true]) {
        test(`Back, Back ${gap} ms apart, first B${first}, second B${second}, ${grant ? 'after' : 'before'} the grant: one exit, one pop`, () => {
          const r = watchRoute({ teardown: 'later' });
          const deliver = (order: string) => {
            const pressId = r.B();
            for (const c of order) {
              if (c === 'N') r.N(); else r.E(pressId);
            }
          };
          deliver(first);
          if (grant) r.granted();
          r.wait(gap);
          deliver(second);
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
  const one = r.B();
  expect(r.E(one)).toBe('taken');
  expect(r.E(one)).toBe('none');
  expect(r.actions).toEqual(['hand-off']);
  const two = r.B();
  expect(r.E(two)).toBe('exit');
  r.B();
  expect(r.E()).toBe('none');
  expect(r.closes()).toBe(1);
});

test('a cancelled Menu whose removal came first does nothing; the next press is the first Back', () => {
  const r = watchRoute();
  r.B(); r.N(); r.C();
  expect(r.actions).toEqual([]);
  expect(r.pops()).toBe(0);
  r.press();
  expect(r.actions).toEqual(['hand-off']);
});

test('a removal after a cancelled Menu acts as a Back of its own (fails open)', () => {
  const r = watchRoute();
  r.B(); r.C(); r.N();
  expect(r.actions).toEqual(['hand-off']);
});

test('a single held Back far from any other is one hide, however late its removal comes', () => {
  const r = watchRoute();
  r.B(); r.E();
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
  r.N('replace');
  expect(r.passes()).toBe(1);
  expect(r.pops()).toBe(1);
});

// Back always does something: a press the scope did not see is acted on once by its removal.
test('focus outside the scope (no facts): each removal acts, and the screen exits when nothing holds Back', () => {
  const r = watchRoute();
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  r.wait(SAME_PRESS_MS + 10);
  r.N();
  // The second unidentified press during the hand-off hides the old way.
  expect(r.actions).toEqual(['hand-off', 'hide']);
  r.wait(SAME_PRESS_MS + 10);
  r.N();
  expect(r.closes()).toBe(1);
  expect(r.pops()).toBe(1);
});

test('a failure or loading screen (nothing holds Back, focus outside the scope): one removal exits', () => {
  const r = watchRoute({ hold: false });
  r.N();
  expect(r.closes()).toBe(1);
  expect(r.pops()).toBe(1);
  expect(r.popsUnder()).toBe(0);
});

test('a press outside the scope delivered twice (its removal and its hardware event) acts once', () => {
  const r = watchRoute();
  r.N(); r.H();
  expect(r.actions).toEqual(['hand-off']);
  const r2 = watchRoute();
  r2.H(); r2.N();
  expect(r2.actions).toEqual(['hand-off']);
});

test('a scoped press, then a press outside the scope: the second acts by its removal', () => {
  const r = watchRoute({ hold: false });
  // The first one's removal is its own; the second has no began, so its removal is a press of its own.
  r.B(); r.N();
  expect(r.closes()).toBe(0);
  r.wait(SAME_PRESS_MS + 10);
  r.N();
  expect(r.closes()).toBe(1);
});

test('the scope loses a Menu press that is down (a reset): it acts at once, and its end or removal not again', () => {
  for (const order of ['BNR', 'BRN', 'BNRE'] as const) {
    const r = watchRoute({ hold: false });
    for (const c of order) {
      if (c === 'B') r.B(); else if (c === 'N') r.N(); else if (c === 'R') r.R(); else r.E();
    }
    expect(r.closes()).toBe(1);
  }
  // A reset of the whole recognizer (no press id) counts for the Menu press down.
  const r = watchRoute();
  r.B(); r.N(); r.R(0);
  expect(r.actions).toEqual(['hand-off']);
});

test('backgrounding forgets the press down: after returning, a removal acts', () => {
  const r = watchRoute();
  r.B();
  r.forget();
  r.N();
  expect(r.actions).toEqual(['hand-off']);
});

test('a press whose begin the player did not hear as the owner acts by its removal, and its end not again', () => {
  const r = watchRoute({ hold: false });
  // Its began came before the player registered (a render's gap): no record, so the removal acts.
  r.player()?.release();
  r.B();
  const late = r.host.player('front');
  r.N();
  expect(r.closes()).toBe(1);
  expect(late.completed(1)).toBe('none');
});

test('a page pushed over the player (the route not focused): its host closes and Back is the page\'s again', () => {
  const r = watchRoute();
  r.closeHost();
  expect(r.host.owns()).toBe(false);
  // The controls still hold Back, so the menu key is on and the hardware event reaches them the old way.
  expect(r.menuKey()).toBe(true);
  r.H();
  expect(r.actions).toEqual(['hand-off']);
});

test('the scoped path belongs to the newest player of the open host: a rear player\'s facts do nothing', () => {
  const r = watchRoute();
  const rear = r.host.player('rear');
  rear.release();
  const front = r.player();
  // The rear player registered last but has gone; the front one's facts act.
  r.B();
  expect(r.E()).toBe('taken');
  const second = r.host.player('second');
  // Now the newest is `second`: the front player's facts do nothing.
  second.began(9);
  r.B();
  expect(front?.completed(2)).toBe('none');
  expect(second.completed(9)).toBe('exit');
  second.release();
});

test('a player belongs to its own screen\'s host: another screen\'s open host does not take it', () => {
  const r = watchRoute({ hosted: false });
  expect(r.host.owns()).toBe(false);
  const other = r.holds.host();
  const close = other.open(() => {});
  expect(other.owns()).toBe(false);
  expect(r.menuKey()).toBe(true);
  close();
});

test('unscoped (the route at the root of its stack): hardware Back keeps the time rule, and the menu key is on', () => {
  const r = watchRoute({ hosted: false });
  expect(r.menuKey()).toBe(true);
  r.H();
  expect(r.actions).toEqual(['hand-off']);
  r.wait(200);
  r.H();
  expect(r.actions).toEqual(['hand-off', 'hide']);
  expect(r.closes()).toBe(0);
});

test('unscoped (a host without press facts): the removal goes to the holds by the time rule, and never exits', () => {
  const r = watchRoute({ facts: false });
  expect(r.host.owns()).toBe(false);
  r.N();
  r.N();
  expect(r.actions).toEqual(['hand-off']);
  r.wait(SAME_PRESS_MS + 10);
  r.N();
  expect(r.actions).toEqual(['hand-off', 'hide']);
  expect(r.closes()).toBe(0);
});

test('a removal that reaches JavaScript after the next press began is still its own press\'s: B1 E1 B2 N1 E2 N2', () => {
  // Both presses taken by an open control (a menu that takes every Back): two takes, never a third.
  const r = watchRoute({ hold: false });
  let taken = 0;
  const release = r.holds.hold(() => { taken += 1; return true; });
  const one = r.B(); r.E(one);
  const two = r.B();
  r.N(); r.E(two); r.N();
  expect(taken).toBe(2);
  expect(r.closes()).toBe(0);
  release();
});

test('the one gap left: a scoped press whose removal never came lets the next press outside the scope be consumed once', () => {
  const r = watchRoute({ hold: false });
  // Taken by nothing would exit, so give the press something to do: a hold that takes one Back.
  let taken = 0;
  const release = r.holds.hold(() => { taken += 1; return true; });
  r.B(); r.E();
  expect(taken).toBe(1);
  // A press outside the scope: its removal claims the earlier press's place, and is consumed.
  r.N();
  expect(taken).toBe(1);
  // The next one acts.
  r.wait(SAME_PRESS_MS + 10);
  r.N();
  expect(taken).toBe(2);
  release();
});
