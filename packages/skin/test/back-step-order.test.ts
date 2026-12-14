import { expect, test } from 'bun:test';
import { backHolds } from '../src/back-holds';
import { backSteps } from '../src/widgets/player/back-steps';
import { handOff } from '../src/widgets/player/hand-off';
import type { PlayerPressFact } from '../src/tv-focus';

/**
 * The Back, arrow hand-off on Apple TV's scoped path, as keys.ts and chrome.tsx wire it: each press fact goes
 * to the player's window first (steps.fact), then a Menu end goes to the scoped Back (menuCompleted), whose
 * hold starts the hand-off to the picture, and the window hears what it did (menuActed). The native removal
 * of the route is consumed (fromNavigation) and leaves the window unresolved until the Menu fact comes. The
 * picture's focus request is declined or granted where the replay says; the controls hide on the grant, and
 * then the window's steps are taken. A key event the window does not swallow goes to ordinary routing: a
 * completed Left or Right with the controls hidden steps from the picture; with them up it is navigation.
 */
function player() {
  const holds = backHolds({ listen: () => () => {}, now: () => 0, later: () => 0, cancel: () => {} });
  const steps = backSteps();
  const seeks: number[] = [];
  const navigation: string[] = [];
  let visible = true;
  let state = { hiding: false };
  let release: (() => void) | null = holds.hold(delivery => {
    const step = handOff(state, { type: 'back', laidOut: true, waits: true, identified: delivery.identified });
    state = { hiding: step.hiding };
    if (step.exit) return false;
    if (step.hiding) steps.handOffBegan();
    return true;
  });
  holds.screen(() => {});
  holds.player('front', () => steps.menuPending());
  const take = () => { for (const d of steps.takeSteps(true, !visible)) seeks.push(d); };
  const route = (event: { eventType: string; eventKeyAction: number }) => {
    if (event.eventKeyAction !== 1) return;
    const dir = event.eventType === 'right' ? 1 : event.eventType === 'left' ? -1 : 0;
    if (!dir) return;
    if (visible) navigation.push(event.eventType); else seeks.push(dir);
  };
  steps.onRelease(event => route(event as { eventType: string; eventKeyAction: number }));
  let at = 0;
  const fact = (id: number, type: string, phase: PlayerPressFact['phase'], origin = 'player-close') => {
    const f: PlayerPressFact = { id, type, phase, origin, at: at++ };
    steps.fact(f, visible);
    if (type === 'menu' && phase === 'ended' && holds.menuCompleted('front', id) !== 'none') steps.menuActed();
    take();
  };
  return {
    fact,
    /** The native stack's removal for the Menu press reaches JavaScript. */
    removal: () => { expect(holds.fromNavigation(true)).toBe('taken'); },
    key: (eventType: string, eventKeyAction = 1) => { const event = { eventType, eventKeyAction }; if (!steps.swallows(event)) route(event); },
    /** The picture's request answered: declined while a press is down, or granted (the controls hide). */
    declined: () => {},
    granted: () => {
      const step = handOff(state, { type: 'outcome', target: 'player-stage-input', outcome: 'granted' });
      state = { hiding: step.hiding };
      if (step.hide) { steps.granted(); visible = false; release?.(); release = null; }
      take();
    },
    seeks, navigation, visible: () => visible,
  };
}

for (const [arrow, sign] of [['right', 1], ['left', -1]] as const) {
  test(`the 04:36:33 trace: Back, ${arrow}, ${arrow} with the Menu fact reaching JavaScript late takes exactly two steps`, () => {
    // Native order: Menu end (press 4), the removal reaches JavaScript, the first arrow begins on Close, the
    // picture request is declined while it is down, it ends, the request is granted, the second arrow on the
    // picture. JavaScript hears the removal first, then the first arrow's key event, and only then the facts.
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
    p.key(arrow, 0);
    p.key(arrow);
    expect(p.seeks).toEqual([sign, sign]);
    expect(p.navigation).toEqual([]);
  });

  test(`the same trace with the facts on time: Back, ${arrow}, ${arrow} takes exactly two steps in every key event order`, () => {
    for (const keyFirst of [false, true]) {
      const p = player();
      p.fact(4, 'menu', 'began');
      p.fact(4, 'menu', 'ended');
      p.removal();
      p.fact(5, arrow, 'began');
      p.declined();
      if (keyFirst) p.key(arrow);
      p.fact(5, arrow, 'ended');
      if (!keyFirst) p.key(arrow);
      p.granted();
      p.fact(6, arrow, 'began', 'player-stage-input');
      p.fact(6, arrow, 'ended', 'player-stage-input');
      p.key(arrow);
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
    p.fact(4, 'menu', 'began');
    p.removal();
    p.fact(4, 'menu', 'ended');
    p.fact(5, arrow, 'began');
    p.declined();
    p.fact(5, arrow, 'cancelled');
    p.granted();
    expect(p.seeks).toEqual([]);
    expect(p.navigation).toEqual([]);
  });
}

test('a key event held for a press outside the scope goes to ordinary routing once the window is resolved', () => {
  const p = player();
  p.fact(4, 'menu', 'began');
  p.removal();
  // No fact ever comes for this press: held while the window is unresolved, then let go once, at the grant,
  // before the controls hide (chrome.tsx tells the window first), so it is routed as the navigation it was.
  p.key('right');
  expect(p.navigation).toEqual([]);
  p.fact(4, 'menu', 'ended');
  p.granted();
  expect(p.seeks).toEqual([]);
  expect(p.navigation).toEqual(['right']);
});
