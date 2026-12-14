import { expect, test } from 'bun:test';
import { HOLD_MS } from '../src/widgets/player/back-steps';
import { watchPlayer } from './back-harness';

// Sequences from the review of the scoped Back and the step window that the current reducers get wrong.
// Each is marked `failing`: it passes while the reducers still fail it, and turns red once they are right
// (then drop the mark).

test.failing('one Menu press whose removal reaches JavaScript before its facts (N, began, ended) is one Back', () => {
  const p = watchPlayer();
  p.N();
  p.fact(1, 'menu', 'began');
  p.fact(1, 'menu', 'ended');
  expect(p.dispositions()).toBe(1);
  expect(p.out.exits).toBe(0);
});

test.failing('the outcome of a later Right does not depend on the clock (a window Right that stepped with no key event, then a Right on the timeline)', () => {
  const run = (gap: number) => {
    const p = watchPlayer();
    p.fact(1, 'menu', 'began');
    p.fact(1, 'menu', 'ended');
    p.N();
    // A window Right on Close that moved focus: its facts, no key event.
    p.fact(2, 'right', 'began', 'player-close');
    p.fact(2, 'right', 'ended', 'player-close');
    p.grant();
    p.advance(gap);
    // The controls came back and a genuine Right on the timeline sends its key event.
    p.key('right', 'player-scrub');
    return { seeks: p.out.seeks, navigation: p.out.navigation };
  };
  expect(run(HOLD_MS - 1)).toEqual(run(HOLD_MS));
});

test.failing('an arrow recognizer reset (no press id) while Menu is down, then the Menu press cancelled: no Back', () => {
  const p = watchPlayer();
  p.fact(1, 'menu', 'began');
  p.N();
  p.fact(0, 'none', 'reset', 'none');
  p.fact(1, 'menu', 'cancelled');
  expect(p.dispositions()).toBe(0);
});

test.failing('a cancelled Menu press never acts, even when its removal comes after the cancel', () => {
  const p = watchPlayer();
  p.fact(1, 'menu', 'began');
  p.fact(1, 'menu', 'cancelled');
  p.N();
  expect(p.dispositions()).toBe(0);
});

test.failing('four scoped presses whose removals never came do not swallow four later presses outside the scope', () => {
  // An open menu takes every Back, so none exits.
  const p = watchPlayer({ menuOpen: true });
  for (let id = 1; id <= 4; id += 1) {
    p.fact(id, 'menu', 'began');
    p.fact(id, 'menu', 'ended');
    p.advance(1000);
  }
  expect(p.dispositions()).toBe(4);
  for (let k = 0; k < 4; k += 1) { p.N(); p.advance(1000); }
  expect(p.dispositions()).toBe(8);
});

test.failing('two presses outside the scope 250 ms apart are two Backs', () => {
  const p = watchPlayer();
  p.N();
  p.advance(250);
  p.N();
  expect(p.dispositions()).toBe(2);
});

test.failing('a Right begun while Menu was down with no key event does not take the key event of a window Right on the same control', () => {
  const p = watchPlayer();
  p.fact(1, 'menu', 'began');
  p.fact(2, 'right', 'began', 'player-close');
  p.fact(2, 'right', 'ended', 'player-close');
  p.fact(1, 'menu', 'ended');
  p.N();
  p.fact(3, 'right', 'began', 'player-close');
  p.key('right', 'player-close');
  p.fact(3, 'right', 'ended', 'player-close');
  p.grant();
  // The window press steps once and its key event goes nowhere else.
  expect(p.out.seeks).toEqual([1]);
  expect(p.out.navigation).toEqual([]);
});

for (const gap of [220, 400, 550]) {
  test.failing(`two presses outside the scope ${gap} ms apart are two Backs`, () => {
    const p = watchPlayer({ menuOpen: true });
    p.N();
    p.advance(gap);
    p.N();
    expect(p.dispositions()).toBe(2);
  });
}

test('a removal claims the oldest scoped press without one: B1 E1 B2 N1 C2, then a removal outside the scope acts', () => {
  // Oldest first: N1 is press 1's; press 2 is cancelled and its record goes; the next removal acts.
  // Newest first would give N1 to press 2, leave press 1 claimable, and swallow the next removal.
  const p = watchPlayer({ menuOpen: true });
  p.fact(1, 'menu', 'began');
  p.fact(1, 'menu', 'ended');
  p.fact(2, 'menu', 'began');
  p.N();
  p.fact(2, 'menu', 'cancelled');
  expect(p.dispositions()).toBe(1);
  p.advance(1000);
  p.N();
  expect(p.dispositions()).toBe(2);
});

test.failing('a key event released by the bound before its facts arrive is not also a step (fact and key channels 1.6 s apart)', () => {
  const p = watchPlayer();
  p.fact(1, 'menu', 'began');
  p.fact(1, 'menu', 'ended');
  p.N();
  p.key('right', 'player-close');
  p.advance(HOLD_MS + 100);
  p.fact(2, 'right', 'began', 'player-close');
  p.fact(2, 'right', 'ended', 'player-close');
  p.grant();
  expect(p.out.seeks.length + p.out.navigation.length).toBe(1);
});

test.failing('a window press whose key event comes 1.6 s late is not routed as a second press', () => {
  const p = watchPlayer();
  p.fact(1, 'menu', 'began');
  p.fact(1, 'menu', 'ended');
  p.N();
  p.fact(2, 'right', 'began', 'player-close');
  p.fact(2, 'right', 'ended', 'player-close');
  p.grant();
  p.advance(HOLD_MS + 100);
  p.key('right', 'player-close');
  expect(p.out.seeks).toEqual([1]);
  expect(p.out.navigation).toEqual([]);
});
