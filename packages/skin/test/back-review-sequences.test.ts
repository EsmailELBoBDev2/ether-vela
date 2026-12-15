import { expect, test } from 'bun:test';
import { HOLD_MS } from '../src/widgets/player/back-steps';
import { CLAIM_WAIT_MS, watchScreen } from './back-harness';

// The sequences from the review of the scoped Back and the step window, replayed against the native claim
// (back-harness.ts). The Menu ones hold now; the arrow ones wait for the arrow part and are marked `failing`
// (each passes while the step window still fails it, and turns red once it is right: then drop the mark).

/** One Menu press, owned (armed) or not (a host without the claim), with everything delivered. */
const back = (p: ReturnType<typeof watchScreen>, k: number) => { p.native.menuBegan(k); p.native.menuEnded(k); p.settle(); };

test('one Menu press is one Back, owned (facts only) or not (its removal only)', () => {
  for (const options of [{ armed: true }, { claims: false }]) {
    const p = watchScreen(options);
    back(p, 1);
    expect(p.dispositions()).toBe(1);
    expect(p.out.exits).toBe(0);
  }
});

test('the outcome of a later Right does not depend on the clock (a window Right that stepped with no key event, then a Right on the timeline)', () => {
  const run = (gap: number) => {
    const p = watchScreen({ armed: true });
    back(p, 1);
    // A window Right on Close that moved focus: its facts, no key event.
    p.native.arrowBegan(2, 1);
    p.native.arrowEnded(2, 1);
    p.settle();
    p.grant();
    p.advance(gap);
    // The controls came back and a genuine Right on the timeline sends its key event.
    p.key('right', 'player-scrub');
    return { seeks: p.out.seeks, navigation: p.out.navigation };
  };
  expect(run(HOLD_MS - 1)).toEqual(run(HOLD_MS));
});

test('a Menu press that is cancelled or interrupted never acts, owned or not, whatever else is lost', () => {
  for (const options of [{ armed: true }, { claims: false }]) {
    for (const end of ['cancelled', 'interrupted'] as const) {
      const p = watchScreen(options);
      p.native.menuBegan(1);
      p.settle();
      if (end === 'cancelled') p.native.menuCancelled(1); else p.native.menuInterrupted(1);
      p.settle();
      // A press not owned that Home interrupts still gives the screen's removal (today's path): it acts.
      expect(p.dispositions()).toBe(end === 'interrupted' && 'claims' in options ? 1 : 0);
    }
  }
});

test('four owned presses, then four presses not owned: eight Backs', () => {
  // An open menu takes every Back, so none exits.
  const p = watchScreen({ menuOpen: true, armed: true });
  for (let k = 1; k <= 4; k += 1) { back(p, k); p.advance(1000); }
  expect(p.dispositions()).toBe(4);
  // The player leaves (disarmed): the next presses are not owned and act by their removals.
  p.leave();
  p.settle();
  for (let k = 5; k <= 8; k += 1) { back(p, k); p.advance(1000); }
  expect(p.dispositions()).toBe(8);
});

for (const gap of [220, 250, 400, 550]) {
  test(`two presses not owned ${gap} ms apart are two Backs`, () => {
    const p = watchScreen({ menuOpen: true, claims: false });
    back(p, 1);
    p.advance(gap);
    back(p, 2);
    expect(p.dispositions()).toBe(2);
  });
}

test('a Right begun while Menu was down with no key event does not take the key event of a window Right on the same control', () => {
  const p = watchScreen({ armed: true });
  p.native.menuBegan(1);
  p.native.arrowBegan(2, 1);
  p.native.arrowEnded(2, 1);
  p.native.menuEnded(1);
  p.settle();
  p.native.arrowBegan(3, 1);
  p.deliverAll();
  p.key('right', 'player-close', 1, 3);
  p.native.arrowEnded(3, 1);
  p.settle();
  p.grant();
  // The window press steps once and its key event goes nowhere else.
  expect(p.out.seeks).toEqual([1]);
  expect(p.out.navigation).toEqual([]);
});

test('an owned press, an owned press cancelled, then a press not owned: two Backs, in any delivery order', () => {
  for (const removalFirst of [false, true]) {
    const p = watchScreen({ menuOpen: true, armed: true });
    back(p, 1);
    p.native.menuBegan(2);
    // The player leaves while press 2 is down; press 3 begins after the disarm and is not owned.
    p.leave();
    p.native.call();
    p.native.menuCancelled(2);
    // With the player gone the screen is on the base path, where a removal this soon after a handled press is
    // that press (the time rule, unchanged from before the claim): a second later press 3 is its own Back; at
    // 100 ms it is taken as press 1's.
    p.advance(1000);
    p.native.menuBegan(3);
    p.native.menuEnded(3);
    if (removalFirst) { p.removal(); p.settle(); } else p.settle();
    expect(p.dispositions()).toBe(2);
  }
  const p = watchScreen({ menuOpen: true, armed: true });
  back(p, 1);
  p.leave();
  p.settle();
  p.advance(100);
  back(p, 3);
  expect(p.dispositions()).toBe(1);
  expect(p.absorbed(3)).toBe('base');
});

test('a claimed press whose facts and key event all reach JavaScript 1.6 s late (past the bound) steps once', () => {
  const p = watchScreen({ armed: true });
  back(p, 1);
  // The press the claim took: React Native's key event for it is published after its end and now comes on
  // the facts' own channel, identified; nothing reaches JavaScript for 1.6 s.
  p.native.arrowBegan(2, 1);
  p.native.arrowEnded(2, 1);
  p.key('right', 'player-close', 1, 2);
  p.advance(HOLD_MS + 100);
  p.settle();
  p.grant();
  // It began in the hand-off and was claimed: one step, the seek, however late its key event.
  expect(p.out.seeks).toEqual([1]);
  expect(p.out.navigation).toEqual([]);
});

test('a window press whose key event comes 1.6 s late is not routed as a second press', () => {
  const p = watchScreen({ armed: true });
  back(p, 1);
  p.native.arrowBegan(2, 1);
  p.native.arrowEnded(2, 1);
  p.settle();
  p.grant();
  p.advance(HOLD_MS + 100);
  p.key('right', 'player-close', 1, 2);
  p.settle();
  expect(p.out.seeks).toEqual([1]);
  expect(p.out.navigation).toEqual([]);
});

// The claim's own races (plan checks): the disarm crossing a fact, the stream's listener, a replacement.
test('a fact sent before the disarm still acts: the listener stays until the disarm is answered', () => {
  const p = watchScreen({ armed: true });
  p.native.menuBegan(1);
  p.native.menuEnded(1);
  // The player leaves before the fact arrives; native runs the disarm after it sent the fact.
  p.leave();
  p.native.call();
  p.deliverAll();
  expect(p.dispositions()).toBe(1);
  expect(p.native.pendingRemovals()).toBe(0);
});

test('a press that begins owned and ends after the player stops listening: one terminal fact, JS decides, once', () => {
  const p = watchScreen({ menuOpen: true, armed: true });
  p.native.menuBegan(1);
  p.leave();
  p.native.call();
  // The arming's `disarmed` answer waits for the press's terminal, so its listener is still there.
  p.deliverAll();
  expect(p.native.listeners()).toBe(2);
  p.native.menuEnded(1);
  expect(p.native.pendingRemovals()).toBe(0);
  p.settle();
  expect(p.dispositions()).toBe(1);
  expect(p.acts(1)).toEqual(['fact']);
  expect(p.native.listeners()).toBe(1);
});

test('the app goes to the background while an owned press is down: it ends interrupted and nothing acts', () => {
  const p = watchScreen({ menuOpen: true, armed: true });
  p.native.menuBegan(1);
  p.native.menuInterrupted(1);
  p.settle();
  expect(p.native.presses()[0].terminal).toBe('interrupted');
  expect(p.dispositions()).toBe(0);
  back(p, 2);
  expect(p.dispositions()).toBe(1);
});

test('controls hidden: Menu stays owned, and the next press exits the route once', () => {
  const p = watchScreen({ armed: true });
  back(p, 1);
  p.grant();
  expect(p.out.exits).toBe(0);
  back(p, 2);
  expect(p.out.exits).toBe(1);
  expect(p.acts(2)).toEqual(['fact']);
  expect(p.native.presses().map(m => m.owned)).toEqual([true, true]);
});

test('a replacement player never takes the facts of the generation before it', () => {
  const p = watchScreen({ menuOpen: true, armed: true });
  p.native.menuBegan(1);
  p.leave();
  p.rearm();
  p.native.call();
  p.native.call();
  p.native.menuEnded(1);
  p.settle();
  // Press 1 belonged to the first generation, disarmed before it ended while the second is armed on the same
  // screen: it acts on neither (no fact, no removal).
  expect(p.dispositions()).toBe(0);
  expect(p.native.pendingRemovals()).toBe(0);
  back(p, 2);
  expect(p.dispositions()).toBe(1);
  expect(p.acts(2)).toEqual(['fact']);
  expect(p.native.presses().map(m => m.owned)).toEqual([true, true]);
});

test('an owned press ending after its screen went is dropped, never sent to the page beneath', () => {
  const p = watchScreen({ armed: true, menuOpen: false });
  back(p, 1);
  p.native.menuBegan(2);
  p.native.menuBegan(3);
  p.native.menuEnded(2);
  p.settle();
  expect(p.out.exits).toBe(1);
  // The route is gone (exit), so the screen is no longer there: press 3 gets no removal.
  p.native.menuEnded(3);
  expect(p.native.pendingRemovals()).toBe(0);
});

// The arrow claim's exits (review of the arrow part): it belongs to the player that opened it, and the shared
// code, not a clock, says when the hand-off is over.
for (const how of ['a second Menu exits', 'a page is pushed', 'the player unmounts'] as const) {
  test(`the player leaves before picture focus lands (${how}): an arrow on the next page is that page's own`, () => {
    const p = watchScreen({ armed: true });
    back(p, 1);
    if (how === 'a second Menu exits') { p.grant(); back(p, 2); expect(p.out.exits).toBe(1); }
    else if (how === 'a page is pushed') p.cover();
    else p.unmount();
    p.settle();
    p.advance(500);
    p.native.arrowBegan(3, 1, 'elsewhere');
    p.native.arrowEnded(3, 1);
    p.key('right', 'elsewhere', 1, 3);
    p.settle();
    expect(p.out.elsewhere).toEqual(['right']);
    expect(p.out.seeks).toEqual([]);
  });
}

test('focus lands on another control and the controls come back: a Right on the scrubber is the scrubber\'s', () => {
  const p = watchScreen({ armed: true });
  back(p, 1);
  p.grant();
  p.native.focusLands('other');
  p.advance(300);
  p.showControls();
  p.native.arrowBegan(2, 1, 'player-scrub');
  p.native.arrowEnded(2, 1);
  p.key('right', 'player-scrub', 1, 2);
  p.settle();
  expect(p.out.navigation).toEqual(['right']);
  expect(p.out.seeks).toEqual([]);
  // It goes on as the scrubber's own key event, with where focus is.
  expect(p.out.routed).toEqual(['right@player-scrub']);
});

test('no clock decides a hand-off arrow: a Right before picture focus lands acts the same at 1.99 s and 2.01 s', () => {
  const run = (at: number) => {
    const p = watchScreen({ armed: true });
    back(p, 1);
    p.grant();
    p.advance(at);
    p.native.arrowBegan(2, 1, 'player-close');
    p.native.arrowEnded(2, 1);
    p.key('right', 'player-close', 1, 2);
    p.settle();
    return { seeks: p.out.seeks, navigation: p.out.navigation };
  };
  expect(run(1990)).toEqual(run(2010));
  expect(run(1990)).toEqual({ seeks: [1], navigation: [] });
});

test('overlapping players: after the newer one leaves, the remaining player\'s fresh presses act', () => {
  const p = watchScreen({ menuOpen: true, armed: true });
  const leaveOther = p.overlap();
  p.settle();
  back(p, 1);
  expect(p.dispositions()).toBe(1);
  leaveOther();
  p.settle();
  back(p, 2);
  expect(p.dispositions()).toBe(2);
  expect(p.acts(2)).toEqual(['fact']);
});

test('a disarm is answered even for a press that never began, and for one whose end never comes', () => {
  const p = watchScreen({ menuOpen: true, armed: true });
  p.native.menuAsked(1);
  p.native.menuBegan(2);
  p.settle();
  p.leave();
  p.settle();
  // Press 1 never began: dropped at the disarm. Press 2 is down: the disarm waits for it, bounded.
  expect(p.native.listeners()).toBe(2);
  p.advance(CLAIM_WAIT_MS);
  p.settle();
  expect(p.native.presses().find(m => m.k === 2)?.terminal).toBe('interrupted');
  expect(p.native.listeners()).toBe(1);
  // Its real end after that reports nothing and acts nothing.
  p.native.menuEnded(2);
  p.settle();
  expect(p.dispositions()).toBe(0);
});

test('a resolve names the Menu press whose hand-off it ends, not a later one', () => {
  const p = watchScreen({ armed: true });
  back(p, 1);
  // A second player registers (its arming not run yet), so press 2, still this player's generation, is
  // refused here: it opened a native window but began no hand-off.
  p.overlap();
  p.native.menuBegan(2);
  p.native.menuEnded(2);
  p.deliverAll();
  p.abandon();
  expect(p.out.resolves).toEqual(['1:1']);
});

test('a Right begun in the hand-off and still down when the controls come back has one outcome', () => {
  const p = watchScreen({ armed: true });
  back(p, 1);
  p.native.arrowBegan(2, 1);
  p.settle();
  p.grant();
  p.native.focusLands('other');
  p.showControls();
  p.settle();
  p.native.arrowEnded(2, 1);
  p.key('right', 'player-scrub', 1, 2);
  p.settle();
  expect(p.out.seeks.length + p.out.navigation.length).toBe(1);
});

test('a Right begun in the hand-off and still down when Info opens after the grant has one outcome', () => {
  const p = watchScreen({ armed: true });
  back(p, 1);
  p.native.arrowBegan(2, 1);
  p.settle();
  p.grant();
  p.openInfo();
  p.native.arrowEnded(2, 1);
  p.key('right', 'player-close', 1, 2);
  p.settle();
  expect(p.out.seeks.length + p.out.navigation.length).toBe(1);
});

// Exits of the claim when the stream or the foreground goes (review of the claim, items 1 and 2).
test('the last listener of the stream goes while an owned Menu is down and its end never comes: the press is closed and its observer retired', () => {
  const p = watchScreen({ menuOpen: true, armed: true });
  p.native.menuBegan(1);
  p.settle();
  expect(p.native.openOwned()).toBe(1);
  p.dropStream();
  p.settle();
  // Nothing is left open, so nothing keeps the generation's observer on the screen.
  expect(p.native.openOwned()).toBe(0);
  expect(p.native.observers()).toBe(0);
  expect(p.native.presses()[0].terminal).toBe('interrupted');
  // Nobody could hear it: nothing was reported, nothing acted, no removal.
  expect(p.native.presses()[0].sent).toBe(false);
  expect(p.dispositions()).toBe(0);
  expect(p.native.pendingRemovals()).toBe(0);
});

test('an explicit disarm while the stream listens still waits for the open press and answers after its terminal', () => {
  const p = watchScreen({ menuOpen: true, armed: true });
  p.native.menuBegan(1);
  p.leave();
  p.settle();
  expect(p.native.openOwned()).toBe(1);
  expect(p.native.observers()).toBe(1);
  p.native.menuEnded(1);
  p.settle();
  expect(p.native.openOwned()).toBe(0);
  expect(p.native.observers()).toBe(0);
  expect(p.acts(1)).toEqual(['fact']);
});

/** Back hands off with the controls up, and a Right begins in the hand-off (claimed). */
const claimedRight = () => {
  const p = watchScreen({ armed: true });
  back(p, 1);
  p.native.arrowBegan(2, 1);
  p.settle();
  return p;
};

test('a claimed Right whose key event comes while the app is in the background is not redirected', () => {
  const p = claimedRight();
  p.background();
  p.native.arrowEnded(2, 1);
  p.key('right', 'player-close', 1, 2);
  p.settle();
  expect(p.native.redirects()).toBe(0);
  expect(p.out.seeks.length + p.out.navigation.length).toBeLessThanOrEqual(1);
});

test('a claimed Right whose key event comes after the app is back in the foreground is not redirected', () => {
  const p = claimedRight();
  p.background();
  p.foreground();
  p.native.arrowEnded(2, 1);
  p.key('right', 'player-close', 1, 2);
  p.settle();
  expect(p.native.redirects()).toBe(0);
  expect(p.out.seeks.length + p.out.navigation.length).toBeLessThanOrEqual(1);
});

test('a claimed Right that outlives the stream is not redirected', () => {
  const p = claimedRight();
  p.dropStream();
  p.settle();
  p.native.arrowEnded(2, 1);
  p.key('right', 'player-close', 1, 2);
  expect(p.native.redirects()).toBe(0);
});

test('a Right claimed in a hand-off that finishes normally is still redirected, and steps once', () => {
  const p = claimedRight();
  // Focus lands on the picture (the window closes) while the Right is still down.
  p.native.focusLands('picture');
  p.grant();
  p.native.arrowEnded(2, 1);
  p.key('right', 'player-close', 1, 2);
  p.settle();
  expect(p.native.redirects()).toBe(1);
  expect(p.out.seeks).toEqual([1]);
  expect(p.out.navigation).toEqual([]);
});
