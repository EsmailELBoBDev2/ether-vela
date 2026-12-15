import { afterEach, beforeEach, expect, test } from 'bun:test';
import { backHolds, SAME_PRESS_MS } from '../src/back-holds';
import { setTvHostFacts } from '../src/tv-focus';
import { watchBackAction } from '../src/widgets/player/back-action';
import type { HideReason } from '../src/widgets/player/idle-visibility';
import { handOff } from '../src/widgets/player/hand-off';

beforeEach(() => setTvHostFacts({ tvFocus: 'system', tvKeyboard: false }));
afterEach(() => setTvHostFacts({ tvFocus: 'none', tvKeyboard: false }));

/**
 * Apple TV, the watch route pushed over a page, hosting its player's scoped Back (back-holds.ts). A Menu
 * press the native claim owns reaches JavaScript only as its claim facts (B began, E ended, C cancelled, I
 * interrupted), of the player's armed generation, which keys.ts hands to the player's ScopedPlayer. Any other
 * Menu press reaches it as:
 * - the native stack's removal of the route (N, a POP), prevented while the route prevents removal and
 *   handed to fromNavigation; once the route is gone, a late removal names a route that is no longer in the
 *   stack and the router ignores it;
 * - the hardware Back event (H), which exists only for a press that ended while the menu key was enabled,
 *   and reaches the Back listeners; one no listener takes falls through to the router's goBack: a removal
 *   of the route while it is there, otherwise a pop of the page under it.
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
  let hiddenBy: HideReason | null = null;
  const actions: string[] = [];
  let release: (() => void) | null = null;
  const hideControls = (identified: boolean) => {
    const step = handOff(state, { type: 'back', laidOut: true, waits: true, identified, hiddenBy });
    state = { hiding: step.hiding };
    if (step.exit) { actions.push('exit'); return false; }
    if (step.hide) { hiddenBy = 'other'; release?.(); release = null; }
    actions.push(step.hide ? 'hide' : 'hand-off');
    return true;
  };
  const action = watchBackAction({
    routeFocused: true, upNext: false, menuOpen: false, info: false,
    failed: options.hold === false, disc: false, controlsVisible: hiddenBy === null,
  });
  if (action === 'controls') release = holds.hold(delivery => hideControls(delivery.identified));
  const granted = (commit = true) => {
    const step = handOff(state, { type: 'outcome', target: 'player-stage-input', outcome: 'granted' });
    state = { hiding: step.hiding };
    if (step.hide) {
      hiddenBy = 'back';
      if (commit) { release?.(); release = null; }
    }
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
  const generation = 1;
  // The facts keep reaching the player after its release, until its disarm is answered (keys.ts).
  const owned = facts ? player : null;
  const fact = (pressId: number, phase: string) => owned?.owned({ id: pressId, phase, claim: generation }) ?? 'none';
  const B = () => { id += 1; fact(id, 'began'); return id; };
  const E = (pressId = id) => fact(pressId, 'ended');
  /** A whole owned Menu press: began, ended (no removal and no hardware event exist for it). */
  const press = () => { const pressId = B(); E(pressId); return pressId; };
  return {
    holds, host, N, H, B, E, press, granted, wait, teardown, pageUnder,
    C: (pressId = id) => fact(pressId, 'cancelled'),
    I: (pressId = id) => fact(pressId, 'interrupted'),
    player: () => player,
    closeHost: () => closeHost(),
    pops: () => pops, popsUnder: () => popsUnder, closes: () => closes, passes: () => passes,
    expire: () => { hiddenBy ??= 'idle'; },
    actions, visible: () => hiddenBy === null, menuKey: () => menuKey, routeThere: () => routeThere,
    pageHold: () => pageHold,
  };
}

test('tvOS keeps the menu key off on the scoped path and one owned Menu hides controls without leaving playback', () => {
  const r = watchRoute();
  expect(r.host.owns()).toBe(true);
  expect(r.menuKey()).toBe(false);
  r.press();
  expect(r.actions).toEqual(['hand-off']);
  expect(r.pops()).toBe(0);
  r.granted();
  expect(r.visible()).toBe(false);
  expect(r.routeThere()).toBe(true);
  expect(r.closes()).toBe(0);
});

test('before commit, idle expiry keeps the first Menu in playback and a Back grant lets the second exit', () => {
  const idle = watchRoute();
  idle.expire();
  expect(idle.holds.holding()).toBe(true);
  idle.press();
  expect(idle.closes()).toBe(0);
  expect(idle.actions).toEqual(['hand-off']);

  const r = watchRoute();
  r.press();
  r.granted(false);
  expect(r.visible()).toBe(false);
  expect(r.holds.holding()).toBe(true);
  r.press();
  expect(r.actions).toEqual(['hand-off', 'exit']);
  expect(r.closes()).toBe(1);
  expect(r.pops()).toBe(1);
  expect(r.popsUnder()).toBe(0);
});

// Two owned presses at any spacing, before or after the grant: one hand-off, one exit, one pop.
for (const gap of [10, 200, 300, 400, 2000]) {
  for (const grant of [false, true]) {
    test(`Back, Back ${gap} ms apart, ${grant ? 'after' : 'before'} the grant: one exit, one pop`, () => {
      const r = watchRoute({ teardown: 'later' });
      r.press();
      if (grant) r.granted();
      r.wait(gap);
      r.press();
      expect(r.actions).toEqual(grant ? ['hand-off'] : ['hand-off', 'exit']);
      expect(r.closes()).toBe(1);
      expect(r.pops()).toBe(1);
      expect(r.popsUnder()).toBe(0);
    });
  }
}

test('after the exit, a press on the page under the route is the page\'s own', () => {
  for (const teardown of ['now', 'later'] as const) {
    const r = watchRoute({ teardown });
    r.press();
    r.wait(250);
    r.press();
    expect(r.closes()).toBe(1);
    if (teardown === 'later') r.teardown();
    r.pageUnder();
    expect(r.menuKey()).toBe(true);
    r.H();
    expect(r.pops()).toBe(1);
    expect(r.popsUnder()).toBe(1);
  }
});

test('an owned press heard twice acts once, and a press after the exit does nothing', () => {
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

test('a cancelled or interrupted owned press does nothing; the next press is the first Back', () => {
  for (const end of ['C', 'I'] as const) {
    const r = watchRoute();
    r.B();
    expect(r[end]()).toBe('none');
    expect(r.actions).toEqual([]);
    r.press();
    expect(r.actions).toEqual(['hand-off']);
  }
});

test('a single held Back is one hide, however long it is held', () => {
  const r = watchRoute();
  r.B();
  r.wait(SAME_PRESS_MS * 3);
  r.E();
  r.granted();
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

// Back always does something: a press the claim did not own is acted on by its removal, at once.
test('presses the claim did not own: each removal acts, however close together', () => {
  for (const gap of [10, 250, SAME_PRESS_MS + 10]) {
    const r = watchRoute();
    r.N();
    expect(r.actions).toEqual(['hand-off']);
    r.wait(gap);
    r.N();
    // The second unidentified press during the hand-off hides the old way.
    expect(r.actions).toEqual(['hand-off', 'hide']);
    r.wait(gap);
    r.N();
    expect(r.closes()).toBe(1);
    expect(r.pops()).toBe(1);
  }
});

test('a failure or loading screen (nothing holds Back), a press not owned: one removal exits', () => {
  const r = watchRoute({ hold: false });
  r.N();
  expect(r.closes()).toBe(1);
  expect(r.pops()).toBe(1);
  expect(r.popsUnder()).toBe(0);
});

test('a press not owned delivered twice (its removal and its hardware event, either order) acts once', () => {
  const r = watchRoute();
  r.N(); r.H();
  expect(r.actions).toEqual(['hand-off']);
  const r2 = watchRoute();
  r2.H(); r2.N();
  expect(r2.actions).toEqual(['hand-off']);
  // A third delivery is a press of its own.
  const r3 = watchRoute({ hold: false });
  let taken = 0;
  const release = r3.holds.hold(() => { taken += 1; return true; });
  r3.N(); r3.H(); r3.N();
  expect(taken).toBe(2);
  release();
});

test('an owned press and a press not owned are two Backs, in either order', () => {
  for (const order of ['owned first', 'removal first'] as const) {
    const r = watchRoute({ hold: false });
    let taken = 0;
    const release = r.holds.hold(() => { taken += 1; return true; });
    if (order === 'owned first') { r.press(); r.N(); } else { r.N(); r.press(); }
    expect(taken).toBe(2);
    release();
  }
});

test('owned facts act after their player released, but not once another player registered on the host', () => {
  const r = watchRoute({ hold: false });
  r.B();
  // The player stops being in front before its press ends: its fact still acts (native sent no removal).
  r.teardown();
  expect(r.E()).toBe('exit');
  // A replacement registered before the fact arrived: the fact must not act through the replacement's holds.
  const r2 = watchRoute();
  const second = r2.host.player('second');
  r2.B();
  expect(r2.E()).toBe('none');
  second.release();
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
