import { expect, mock, test } from 'bun:test';
import { preferFocus, type FocusRequestResult, type FocusTargetRef, type PlayerFocusHost, type PlayerPressFact } from '../src/tv-focus';

// The adapter module also holds the controls' focus hook, which reads the platform.
mock.module('react-native', () => ({ Platform: { isTV: true, OS: 'ios' } }));
const { playerRemote } = await import('../src/widgets/player/player-focus');
import type { FocusRequestOutcome } from '../src/widgets/player/focus-request';

/** One host with two mounted players: requests name their scope; facts carry the scope they began in. */
function twoPlayerHost() {
  const asked: { target: string; scope?: string; answer(result: FocusRequestResult): void }[] = [];
  const listeners = new Set<(fact: PlayerPressFact) => void>();
  const host: PlayerFocusHost = {
    requestFocus(target: string, _ref: FocusTargetRef | null, scope?: string) {
      return new Promise<FocusRequestResult>(resolve => { asked.push({ target, scope, answer: resolve }); });
    },
    onPressFact(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
  const fact = (scope: string, id: number, type: string, phase: PlayerPressFact['phase']) =>
    listeners.forEach(listener => listener({ id, type, phase, origin: 'player-toggle', at: id, scope }));
  return { host, asked, fact, listeners };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function heard() {
  const outcomes: string[] = [];
  return { outcomes, report: (target: string, outcome: FocusRequestOutcome) => { outcomes.push(`${target} ${outcome}`); } };
}

test('each player asks for focus inside its own scope, with the same control ids', async () => {
  const { host, asked } = twoPlayerHost();
  const front = heard();
  const rear = heard();
  const a = playerRemote('front', front.report, host);
  const b = playerRemote('rear', rear.report, host);
  a.attach();
  b.attach();
  a.requests.claim('player-stage-input');
  b.requests.claim('player-stage-input');
  expect(asked.map(ask => `${ask.target}@${ask.scope}`)).toEqual(['player-stage-input@front', 'player-stage-input@rear']);
  asked[0].answer('granted');
  await settle();
  // An outcome goes only to the player whose request it answers.
  expect(front.outcomes).toEqual(['player-stage-input granted']);
  expect(rear.outcomes).toEqual([]);
});

test('a player hears only the press facts of its own scope', () => {
  const { host, fact } = twoPlayerHost();
  const a = playerRemote('front', () => {}, host);
  a.attach();
  const seen: string[] = [];
  a.onPressFact(f => seen.push(`${f.scope} ${f.id} ${f.phase}`));
  fact('rear', 1, 'right', 'began');
  fact('front', 2, 'right', 'began');
  expect(seen).toEqual(['front 2 began']);
});

test('a declined request asks again only on an end in its own scope', async () => {
  const { host, asked, fact } = twoPlayerHost();
  const a = playerRemote('front', () => {}, host);
  a.attach();
  a.requests.claim('player-stage-input');
  asked[0].answer('declined');
  await settle();
  fact('rear', 1, 'right', 'ended');
  expect(asked.length).toBe(1);
  fact('front', 2, 'right', 'ended');
  expect(asked.length).toBe(2);
});

test('blurring or unmounting the rear player leaves the front player\'s request and steps intact', async () => {
  const { host, asked, fact, listeners } = twoPlayerHost();
  const front = heard();
  const a = playerRemote('front', front.report, host);
  const b = playerRemote('rear', () => {}, host);
  const detachA = a.attach();
  const detachB = b.attach();
  // The front player is mid hand-off: a declined picture request and a window press that has stepped.
  a.requests.claim('player-stage-input');
  asked[0].answer('declined');
  await settle();
  const feed = (f: PlayerPressFact) => a.steps.fact(f, true);
  a.onPressFact(feed);
  fact('front', 1, 'menu', 'ended');
  a.steps.handOffBegan();
  fact('front', 2, 'right', 'began');
  // The rear player goes inactive, then away.
  b.steps.reset();
  b.requests.drop('blur');
  detachB();
  expect(a.requests.pending()).toBe('player-stage-input');
  fact('front', 2, 'right', 'ended');
  asked[1].answer('granted');
  await settle();
  expect(front.outcomes).toEqual(['player-stage-input declined', 'player-stage-input granted']);
  a.steps.granted();
  expect(a.steps.takeSteps(true, true)).toEqual([1]);
  // The rear player's subscriptions are gone; the front's go when it detaches.
  expect(listeners.size).toBe(1);
  detachA();
  expect(listeners.size).toBe(0);
});

test('an outcome that arrives after the player went away is ignored', async () => {
  const { host, asked } = twoPlayerHost();
  const rear = heard();
  const b = playerRemote('rear', rear.report, host);
  const detach = b.attach();
  const owner = {};
  b.requests.claim('player-scrub', null, owner);
  // What the chrome does as it goes: its own request goes, then its subscriptions.
  b.requests.release(owner, 'teardown');
  detach();
  asked[0].answer('granted');
  await settle();
  expect(rear.outcomes).toEqual(['player-scrub dropped']);
});

test('a player detached and attached again (its effects run again) still retries on its facts', async () => {
  const { host, asked, fact } = twoPlayerHost();
  const a = playerRemote('front', () => {}, host);
  const heardIds: number[] = [];
  a.onPressFact(f => heardIds.push(f.id));
  a.attach()();
  a.attach();
  a.requests.claim('player-stage-input');
  asked[0].answer('declined');
  await settle();
  fact('front', 1, 'right', 'ended');
  expect(asked.length).toBe(2);
  expect(heardIds).toEqual([1]);
});

test('a fact without this player\'s token (untagged: a scope whose token is not set yet) reaches no player', () => {
  const listeners = new Set<(fact: PlayerPressFact) => void>();
  const host: PlayerFocusHost = {
    requestFocus: async () => 'granted' as const,
    onPressFact(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
  const a = playerRemote('front', () => {}, host);
  a.attach();
  const seen: number[] = [];
  a.onPressFact(f => seen.push(f.id));
  listeners.forEach(listener => listener({ id: 7, type: 'right', phase: 'began', origin: 'player-toggle', at: 0 }));
  listeners.forEach(listener => listener({ id: 8, type: 'right', phase: 'began', origin: 'player-toggle', at: 0, scope: '' }));
  listeners.forEach(listener => listener({ id: 9, type: 'right', phase: 'began', origin: 'player-toggle', at: 0, scope: 'front' }));
  expect(seen).toEqual([9]);
});

test('each host adapter gets the claim through the shared requests and does its own focus operation', async () => {
  const view = { requestTVFocus: () => calls.push('requestTVFocus'), focus: () => calls.push('focus') };
  const calls: string[] = [];
  // Android TV, Vega, web, Windows: preferFocus. Invoked with the claim, granted inside it, no call on the view
  // (the control's preferred focus as it mounts is the operation).
  const asked: string[] = [];
  const preferring: PlayerFocusHost = { requestFocus: (target, ref, scope) => { asked.push(`${target} ${ref ? 'view' : 'none'} ${scope}`); return preferFocus(); } };
  const outcomes: string[] = [];
  const a = playerRemote('one', (target, outcome) => outcomes.push(`${target} ${outcome}`), preferring);
  a.attach();
  expect(a.waits).toBe(false);
  // Back's claim of the picture, the one claim these hosts get (the timeline's focus there is its preferred
  // prop, player-focus-way.test.ts), with or without its view yet.
  a.requests.claim('player-stage-input', null);
  a.requests.claim('player-stage-input', view);
  expect(asked).toEqual(['player-stage-input none one', 'player-stage-input view one']);
  expect(outcomes).toEqual(['player-stage-input granted', 'player-stage-input granted']);
  expect(calls).toEqual([]);
  // Apple TV: the native request, asked with the target and this player's scope, answered later.
  const native: string[] = [];
  const pressing: PlayerFocusHost = {
    requestFocus: (target, _ref, scope) => { native.push(`${target} ${scope}`); return Promise.resolve('granted'); },
    onPressFact: () => () => {},
  };
  const heardB: string[] = [];
  const b = playerRemote('two', (target, outcome) => heardB.push(`${target} ${outcome}`), pressing);
  b.attach();
  expect(b.waits).toBe(true);
  b.requests.claim('player-stage-input', view);
  expect(native).toEqual(['player-stage-input two']);
  expect(heardB).toEqual([]);
  await settle();
  expect(heardB).toEqual(['player-stage-input granted']);
  // And the timeline asked from the kept picture (the request way), the other claim this host gets.
  b.requests.claim('player-scrub', view);
  expect(native).toEqual(['player-stage-input two', 'player-scrub two']);
  await settle();
  expect(heardB).toEqual(['player-stage-input granted', 'player-scrub granted']);
  expect(calls).toEqual([]);
});
