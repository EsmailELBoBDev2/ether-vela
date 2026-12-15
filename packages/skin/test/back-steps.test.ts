import { expect, test } from 'bun:test';
import { backStepReadiness, backSteps, playerActiveChanged, windowStepEvent } from '../src/widgets/player/back-steps';
import { routePressFocusEvent, PICTURE_TEST_ID } from '../src/widgets/player/remote-actions';
import { keepsStageOnReveal } from '../src/widgets/player/stage-input';
import { preferFocus, setPlayerFocusHost, setTvHostFacts } from '../src/tv-focus';
import type { Shortcuts } from '../src/widgets/player/keys';
import type { PlayerPressFact } from '../src/tv-focus';

// Replays of the Back hand-off overlap (simulator captures): the scope's press facts in delivered order and the
// React Native key events, with the steps each produces. `seeks` are the hand-off's own steps; a key event
// not swallowed goes to ordinary routing (keys.ts), which steps when it began on the picture or timeline.
let at = 0;
const fact = (id: number, type: string, phase: PlayerPressFact['phase'], origin = 'player-toggle'): PlayerPressFact =>
  ({ id, type, phase, origin, at: at++ });
// React Native names the focused control a key event came from (`focus`); the replays leave it out unless it matters.
const key = (eventType: string, eventKeyAction = 1, focus?: string) => ({ eventType, eventKeyAction, ...(focus ? { focus } : {}) });

// The harness stands in for the chrome and keys.ts: a Menu end that opens the window is followed by the
// Back's hand-off (hiding); the picture is granted at ['granted'] (and at the end, if nothing ended the
// hand-off), the controls hide with it, and the steps are taken then, through the picture-step path.
function replay(steps: (['fact', PlayerPressFact, boolean?] | ['key', { eventType: string; eventKeyAction: number; focus?: string }] | ['granted'] | ['abandoned'])[]) {
  const b = backSteps();
  const seeks: number[] = [];
  const ordinary: string[] = [];
  let hidden = false;
  let ended = false;
  const take = () => { for (const d of b.takeSteps(true, hidden)) seeks.push(d); };
  // As on Apple TV, a key event names a focus: the control its press began on, unless the replay says.
  const origins = new Map<string, string>();
  for (const step of steps) {
    if (step[0] === 'fact') {
      if (step[1].phase === 'began') origins.set(step[1].type, step[1].origin);
      b.fact(step[1], step[2] ?? true);
      if (step[1].type === 'menu' && step[1].phase === 'ended' && (step[2] ?? true)) { b.handOffBegan(); hidden = false; ended = false; }
    } else if (step[0] === 'key') {
      const base = step[1].eventType.replace(/^long(.)/, (_, c: string) => c.toLowerCase());
      const event = step[1].focus || !origins.has(base) ? step[1] : { ...step[1], focus: origins.get(base) };
      if (!b.swallows(event)) ordinary.push(step[1].eventType);
    }
    else if (step[0] === 'granted') { b.granted(); hidden = true; ended = true; }
    else { b.abandoned(); ended = true; }
    take();
  }
  if (!ended) { b.granted(); hidden = true; take(); }
  return { seeks, ordinary };
}

const back = (id = 1): ['fact', PlayerPressFact][] => [['fact', fact(id, 'menu', 'began')], ['fact', fact(id, 'menu', 'ended')]];

test('Back, Right on the toggle in the hand-off: the Right is the first step, once, and its key event goes nowhere else', () => {
  const r = replay([...back(), ['fact', fact(2, 'right', 'began')], ['key', key('right', 0)], ['fact', fact(2, 'right', 'ended')], ['key', key('right')], ['granted'],
    // The second Right begins on the picture: ordinary routing steps it.
    ['fact', fact(3, 'right', 'began', 'player-stage-input')], ['fact', fact(3, 'right', 'ended', 'player-stage-input')], ['key', key('right', 1, 'player-stage-input')]]);
  expect(r.seeks).toEqual([1]);
  // Two steps in all: the hand-off's and ordinary routing's. The first press's key-down is the window's too.
  expect(r.ordinary).toEqual(['right']);
});

test('the same on the timeline: the hand-off steps once and the timeline does not step it again', () => {
  const r = replay([...back(), ['fact', fact(2, 'left', 'began', 'player-scrub')], ['key', key('left')], ['fact', fact(2, 'left', 'ended', 'player-scrub')], ['granted']]);
  expect(r.seeks).toEqual([-1]);
  expect(r.ordinary).toEqual([]);
});

test('the key event may come before or after the end fact; either way one step and no duplicate', () => {
  const before = replay([...back(), ['fact', fact(2, 'right', 'began')], ['key', key('right')], ['fact', fact(2, 'right', 'ended')]]);
  const after = replay([...back(), ['fact', fact(2, 'right', 'began')], ['fact', fact(2, 'right', 'ended')], ['key', key('right')]]);
  expect(before).toEqual({ seeks: [1], ordinary: [] });
  expect(after).toEqual({ seeks: [1], ordinary: [] });
});

test('a cancelled or reset press steps nothing', () => {
  expect(replay([...back(), ['fact', fact(2, 'right', 'began')], ['fact', fact(2, 'right', 'cancelled')]]).seeks).toEqual([]);
  expect(replay([...back(), ['fact', fact(2, 'right', 'began')], ['fact', fact(2, 'right', 'reset')], ['fact', fact(2, 'right', 'ended')]]).seeks).toEqual([]);
});

test('a press that began before the Back ended (in fact order) is not the hand-off\'s', () => {
  const r = replay([['fact', fact(1, 'menu', 'began')], ['fact', fact(2, 'right', 'began')], ['fact', fact(1, 'menu', 'ended')],
    ['fact', fact(2, 'right', 'ended')], ['key', key('right')]]);
  expect(r).toEqual({ seeks: [], ordinary: ['right'] });
});

test('only presses that began on an outgoing control: the picture, none and player-chrome are not', () => {
  for (const origin of ['player-stage-input', 'none', 'player-chrome', '']) {
    const r = replay([...back(), ['fact', fact(2, 'right', 'began', origin)], ['fact', fact(2, 'right', 'ended', origin)], ['key', key('right')]]);
    expect(r).toEqual({ seeks: [], ordinary: ['right'] });
  }
});

test('up, down and select in the hand-off are ordinary navigation', () => {
  const r = replay([...back(), ['fact', fact(2, 'down', 'began')], ['fact', fact(2, 'down', 'ended')], ['key', key('down')],
    ['fact', fact(3, 'select', 'began')], ['fact', fact(3, 'select', 'ended')], ['key', key('select')]]);
  expect(r).toEqual({ seeks: [], ordinary: ['down', 'select'] });
});

test('a long press (held past the long-press recognizer) steps nothing', () => {
  const r = replay([...back(), ['fact', fact(2, 'right', 'began')], ['key', key('longRight', 0)], ['key', key('longRight', 1)], ['fact', fact(2, 'right', 'ended')]]);
  expect(r).toEqual({ seeks: [], ordinary: [] });
});

test('no window without a Back that hides the controls, after the picture is granted, or once abandoned', () => {
  // Settled: arrows with the controls hidden, no Back.
  expect(replay([['fact', fact(2, 'right', 'began', 'player-stage-input')], ['fact', fact(2, 'right', 'ended', 'player-stage-input')], ['key', key('right')]]))
    .toEqual({ seeks: [], ordinary: ['right'] });
  // A Back that closes something else (the info card): the menu end opens nothing.
  expect(replay([['fact', fact(1, 'menu', 'ended'), false], ['fact', fact(2, 'right', 'began'), false], ['fact', fact(2, 'right', 'ended'), false], ['key', key('right')]]))
    .toEqual({ seeks: [], ordinary: ['right'] });
  // +5..+20 ms: the picture was granted before the arrow began (on the picture).
  expect(replay([...back(), ['granted'], ['fact', fact(2, 'right', 'began', 'player-stage-input')], ['fact', fact(2, 'right', 'ended', 'player-stage-input')], ['key', key('right')]]))
    .toEqual({ seeks: [], ordinary: ['right'] });
  // A press on a control after the grant (controls woken again) is ordinary navigation.
  expect(replay([...back(), ['granted'], ['fact', fact(2, 'right', 'began')], ['fact', fact(2, 'right', 'ended')], ['key', key('right')]]))
    .toEqual({ seeks: [], ordinary: ['right'] });
  // Abandoned (a panel opened, a second Back): the press is ordinary again.
  expect(replay([...back(), ['fact', fact(2, 'right', 'began')], ['abandoned'], ['fact', fact(2, 'right', 'ended')], ['key', key('right')]]))
    .toEqual({ seeks: [], ordinary: ['right'] });
});

test('a press in the window still steps when it ends after the grant (the grant waits for it)', () => {
  expect(replay([...back(), ['fact', fact(2, 'right', 'began')], ['granted'], ['fact', fact(2, 'right', 'ended')], ['key', key('right')]]))
    .toEqual({ seeks: [1], ordinary: [] });
});

test('the swallow decision is the same for every listener of one key event', () => {
  const b = windowWith();
  b.fact(fact(2, 'right', 'began'), true);
  const event = key('right');
  expect(b.swallows(event)).toBe(true);
  expect(b.swallows(event)).toBe(true);
  // Another event of the same key has no press left to match: while the window is unresolved it is held,
  // and let go once, to the release listeners, when the window is resolved.
  const released: unknown[] = [];
  b.onRelease(e => released.push(e));
  const other = key('right');
  expect(b.swallows(other)).toBe(true);
  b.granted();
  expect(released).toEqual([other]);
  expect(b.swallows(other)).toBe(false);
});

test('a press that already stepped keeps its key event swallowed when the hand-off ends before that event arrives', () => {
  expect(replay([...back(), ['fact', fact(2, 'right', 'began', 'player-scrub')], ['fact', fact(2, 'right', 'ended', 'player-scrub')], ['granted'], ['abandoned'], ['key', key('right', 1, 'player-scrub')]]))
    .toEqual({ seeks: [1], ordinary: [] });
});

test('an ended press whose key event never came (it moved focus) does not swallow a later Right from the picture', () => {
  // The key event names the picture, which is no control's press.
  expect(replay([...back(), ['fact', fact(2, 'right', 'began')], ['fact', fact(2, 'right', 'ended')], ['granted'], ['abandoned'],
    ['fact', fact(3, 'right', 'began', 'player-stage-input')], ['fact', fact(3, 'right', 'ended', 'player-stage-input')], ['key', key('right', 1, 'player-stage-input')]]))
    .toEqual({ seeks: [1], ordinary: ['right'] });
});

// Deferred taking, as keys.ts does it: the steps wait for the grant and the hide.
function windowWith(b = backSteps()) {
  b.fact(fact(1, 'menu', 'ended'), true);
  b.handOffBegan();
  return b;
}

test('no step is taken before the picture is granted, however ready the caller says it is', () => {
  const b = windowWith();
  b.fact(fact(2, 'right', 'began'), true);
  b.fact(fact(2, 'right', 'ended'), true);
  expect(b.takeSteps(true, true)).toEqual([]);
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([1]);
  expect(b.takeSteps(true, true)).toEqual([]);
});

test('two window arrows before the grant: both key events swallowed, two steps in press order, once', () => {
  const b = windowWith();
  b.fact(fact(2, 'right', 'began'), true);
  b.fact(fact(2, 'right', 'ended'), true);
  expect(b.swallows(key('right'))).toBe(true);
  b.fact(fact(3, 'left', 'began', 'player-scrub'), true);
  b.fact(fact(3, 'left', 'ended', 'player-scrub'), true);
  expect(b.swallows(key('left'))).toBe(true);
  b.granted();
  // Granted, not yet hidden: nothing yet.
  expect(b.takeSteps(true, false)).toEqual([]);
  expect(b.takeSteps(true, true)).toEqual([1, -1]);
  expect(b.takeSteps(true, true)).toEqual([]);
});

test('a window press that ends after the grant and the hide steps at once when the picture is kept, else not at all', () => {
  const late = (ready: boolean) => {
    const b = windowWith();
    b.fact(fact(2, 'right', 'began'), true);
    b.fact(fact(3, 'left', 'began'), true);
    b.fact(fact(2, 'right', 'ended'), true);
    b.granted();
    expect(b.takeSteps(true, true)).toEqual([1]);
    b.fact(fact(3, 'left', 'ended'), true);
    const now = b.takeSteps(true, ready);
    // Not ready now (the full controls came back): dropped, not kept for a later hide.
    return [now, b.takeSteps(true, true)];
  };
  expect(late(true)).toEqual([[-1], []]);
  expect(late(false)).toEqual([[], []]);
});

test('a hand-off interrupted between the step falling due and its taking steps nothing, then or later', () => {
  const b = windowWith();
  b.fact(fact(2, 'right', 'began'), true);
  b.fact(fact(2, 'right', 'ended'), true);
  b.granted();
  // The player went elsewhere (a panel, Up Next, the route) before keys.ts took it.
  expect(b.takeSteps(false, true)).toEqual([]);
  expect(b.takeSteps(true, true)).toEqual([]);
  // abandoned() alone drops it too.
  const c = windowWith();
  c.fact(fact(2, 'left', 'began'), true);
  c.fact(fact(2, 'left', 'ended'), true);
  c.abandoned();
  c.granted();
  expect(c.takeSteps(true, true)).toEqual([]);
});

test('teardown, a new title or the background resets everything: no step at a later hide', () => {
  const b = windowWith();
  b.fact(fact(2, 'right', 'began'), true);
  b.fact(fact(2, 'right', 'ended'), true);
  b.reset();
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([]);
  // And a later arrow is ordinary.
  b.fact(fact(3, 'right', 'began'), true);
  expect(b.swallows(key('right'))).toBe(false);
});

test('a Menu end with no hand-off after it never swallows: the window closes at the first arrow key event', () => {
  const b = backSteps();
  b.fact(fact(1, 'menu', 'ended'), true);
  b.fact(fact(2, 'right', 'began', 'player-scrub'), true);
  // Timeline scrubbing, held and tapped, stays the timeline's.
  expect(b.swallows(key('longRight', 0))).toBe(false);
  b.fact(fact(2, 'right', 'ended', 'player-scrub'), true);
  expect(b.swallows(key('right'))).toBe(false);
  b.fact(fact(3, 'right', 'began', 'player-scrub'), true);
  b.fact(fact(3, 'right', 'ended', 'player-scrub'), true);
  expect(b.swallows(key('right'))).toBe(false);
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([]);
});

test('a held window arrow on the timeline: its long key events are the window\'s (no timeline repeat), an ordinary timeline hold is not', () => {
  const b = windowWith();
  b.fact(fact(2, 'right', 'began', 'player-scrub'), true);
  expect(b.swallows(key('longRight', 0))).toBe(true);
  b.fact(fact(2, 'right', 'ended', 'player-scrub'), true);
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([]);
  const settled = backSteps();
  settled.fact(fact(5, 'right', 'began', 'player-scrub'), true);
  expect(settled.swallows(key('longRight', 0))).toBe(false);
});

test('whether keys.ts may take the steps now: the player active and not elsewhere; the controls hidden or the picture kept', () => {
  const s = { visible: false, menuOpen: false };
  expect(backStepReadiness(s)).toEqual({ owner: true, eligible: true, ready: true });
  expect(backStepReadiness({ ...s, visible: true })).toEqual({ owner: true, eligible: true, ready: false });
  expect(backStepReadiness({ ...s, visible: true, pictureKept: () => true })).toEqual({ owner: true, eligible: true, ready: true });
  for (const off of [{ active: false }, { menuOpen: true }, { infoOpen: true }, { stepBlocked: true }, { elsewhere: () => true }, { liveKey: () => true }]) {
    expect(backStepReadiness({ ...s, ...off }).eligible).toBe(false);
  }
  expect(backStepReadiness({ ...s, liveKey: () => true, liveSteps: true }).eligible).toBe(true);
});

test('a window step is an ordinary picture step: the same seek and timeline reveal, and the picture is kept', () => {
  try {
    setTvHostFacts({ tvFocus: 'system', tvKeyboard: false, pressFocus: true });
    setPlayerFocusHost({ requestFocus: preferFocus, onPressFact: () => () => {} });
    const run = (event: Parameters<typeof routePressFocusEvent>[0]) => {
      const calls: (string | number)[] = [];
      const actions = { visible: false, seekBack: 10, seekForward: 10, wake: (f?: string) => calls.push(`wake:${f}`), seekBy: (n: number) => calls.push(n) } as unknown as Shortcuts;
      const result = routePressFocusEvent(event, actions, null, null, 0);
      return { owner: result.owner, calls };
    };
    const picture = run({ eventType: 'right', eventKeyAction: 1, focus: PICTURE_TEST_ID });
    expect(run(windowStepEvent(1))).toEqual(picture);
    expect(picture).toEqual({ owner: 'picture', calls: [10, 'wake:timeline'] });
    expect(run(windowStepEvent(-1)).calls).toEqual([-10, 'wake:timeline']);
    // Taken once the controls have hidden, the reveal keeps the picture, so a Right begun on it carries on.
    expect(keepsStageOnReveal('timeline', { visible: false, systemFocus: true, pressFocus: true, holdsPressFocus: true, timelineReady: true })).toBe(true);
  } finally {
    setPlayerFocusHost({ requestFocus: preferFocus });
    setTvHostFacts({ tvFocus: 'none', tvKeyboard: false });
  }
});

test('a window closed for want of a hand-off keeps no step: a late Back, hand-off and grant then take nothing', () => {
  // The arrow's end fact, then its key event (ordinary: it acted once), then the JS Back's hand-off.
  const b = backSteps();
  b.fact(fact(1, 'menu', 'ended'), true);
  b.fact(fact(2, 'right', 'began'), true);
  b.fact(fact(2, 'right', 'ended'), true);
  expect(b.swallows(key('right'))).toBe(false);
  b.handOffBegan();
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([]);
});

test('a hand-off begun after its window closed opens nothing: a later press on a control is ordinary', () => {
  const b = backSteps();
  b.fact(fact(1, 'menu', 'ended'), true);
  b.fact(fact(2, 'left', 'began', 'player-scrub'), true);
  expect(b.swallows(key('left'))).toBe(false);
  b.fact(fact(2, 'left', 'ended', 'player-scrub'), true);
  b.handOffBegan();
  b.fact(fact(3, 'right', 'began'), true);
  b.fact(fact(3, 'right', 'ended'), true);
  expect(b.swallows(key('right'))).toBe(false);
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([]);
});

test('the same fact delivered twice (two mounted players feed one window) is counted once', () => {
  const b = backSteps();
  const twice = (f: PlayerPressFact) => { b.fact(f, true); b.fact(f, true); };
  twice(fact(1, 'menu', 'ended'));
  b.handOffBegan();
  twice(fact(2, 'right', 'began'));
  twice(fact(2, 'right', 'ended'));
  expect(b.swallows(key('right'))).toBe(true);
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([1]);
  // Nothing left over to swallow the next arrow.
  b.fact(fact(3, 'right', 'began', 'player-stage-input'), true);
  expect(b.swallows(key('right'))).toBe(false);
});

test('an inactive player (another route over it) neither feeds the window nor takes its steps', () => {
  expect(backStepReadiness({ visible: false, menuOpen: false, active: false }).owner).toBe(false);
  expect(backStepReadiness({ visible: false, menuOpen: false }).owner).toBe(true);
});

test('a player that leaves the front clears the window: back in front, a Right and a long Right are not swallowed', () => {
  const b = windowWith();
  b.fact(fact(2, 'right', 'began'), true);
  b.fact(fact(2, 'right', 'ended'), true);
  b.fact(fact(3, 'right', 'began'), true);
  playerActiveChanged(b, false);
  playerActiveChanged(b, true);
  expect(b.swallows(key('right'))).toBe(false);
  expect(b.swallows(key('longRight', 0))).toBe(false);
  b.granted();
  expect(b.takeSteps(true, true)).toEqual([]);
});
