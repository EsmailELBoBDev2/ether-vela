import { expect, test } from 'bun:test';
import { preferFocus, type FocusRequestResult, type FocusTargetRef, type PlayerPressFact } from '../src/tv-focus';
import { focusRequests, type FocusRequestOutcome } from '../src/widgets/player/focus-request';

/** A host that answers each request when the test says so, with its own press facts. */
function fakeHost(options: { facts?: boolean } = {}) {
  const asked: { target: string; answer(result: FocusRequestResult): void; fail(): void }[] = [];
  const listeners = new Set<(fact: PlayerPressFact) => void>();
  const background = new Set<() => void>();
  let id = 0;
  const host = {
    request(target: string, _ref: FocusTargetRef | null) {
      return new Promise<FocusRequestResult>((resolve, reject) => {
        asked.push({ target, answer: resolve, fail: () => reject(new Error(`no ${target}`)) });
      });
    },
    onPressFact(listener: (fact: PlayerPressFact) => void) {
      if (options.facts === false) return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    onBackground(listener: () => void) {
      background.add(listener);
      return () => { background.delete(listener); };
    },
  };
  const fact = (phase: PlayerPressFact['phase'], type = 'right') => {
    const next: PlayerPressFact = { id: phase === 'began' ? ++id : id, type, phase, origin: 'player-toggle', at: 0 };
    listeners.forEach(listener => listener(next));
  };
  const backgrounded = () => background.forEach(listener => listener());
  return { host, asked, fact, listeners, background, backgrounded };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

function recorder() {
  const outcomes: [string, FocusRequestOutcome, string?][] = [];
  return { outcomes, report: (target: string, outcome: FocusRequestOutcome, reason?: string) => { outcomes.push(reason ? [target, outcome, reason] : [target, outcome]); } };
}

test('a granted claim asks once and is done', async () => {
  const { host, asked, fact } = fakeHost();
  const { outcomes, report } = recorder();
  const requests = focusRequests(host, report);
  requests.claim('player-stage-input');
  expect(asked.map(a => a.target)).toEqual(['player-stage-input']);
  asked[0].answer('granted');
  await settle();
  expect(requests.pending()).toBeNull();
  fact('began');
  fact('ended');
  expect(asked).toHaveLength(1);
  expect(outcomes).toEqual([['player-stage-input', 'granted']]);
});

test('a declined claim waits for the press to end, then asks again', async () => {
  const { host, asked, fact } = fakeHost();
  const requests = focusRequests(host);
  fact('began');
  requests.claim('player-stage-input');
  asked[0].answer('declined');
  await settle();
  expect(requests.pending()).toBe('player-stage-input');
  expect(asked).toHaveLength(1);
  fact('ended');
  expect(asked).toHaveLength(2);
  asked[1].answer('granted');
  await settle();
  expect(requests.pending()).toBeNull();
});

test('a cancelled press wakes a declined claim like an ended one', async () => {
  const { host, asked, fact } = fakeHost();
  const requests = focusRequests(host);
  fact('began');
  requests.claim('player-scrub');
  asked[0].answer('declined');
  await settle();
  fact('cancelled');
  expect(asked.map(a => a.target)).toEqual(['player-scrub', 'player-scrub']);
});

test('a press beginning does not wake a declined claim', async () => {
  const { host, asked, fact } = fakeHost();
  const requests = focusRequests(host);
  requests.claim('player-scrub');
  asked[0].answer('declined');
  await settle();
  fact('began');
  expect(asked).toHaveLength(1);
});

test('overlapping presses: each end asks again until the host grants', async () => {
  const { host, asked, fact } = fakeHost();
  const requests = focusRequests(host);
  fact('began');
  fact('began');
  requests.claim('player-stage-input');
  asked[0].answer('declined');
  await settle();
  fact('ended');
  asked[1].answer('declined');
  await settle();
  expect(requests.pending()).toBe('player-stage-input');
  fact('ended');
  asked[2].answer('granted');
  await settle();
  expect(asked).toHaveLength(3);
  expect(requests.pending()).toBeNull();
});

test('a press that ends while the request is on its way is not missed', async () => {
  const { host, asked, fact } = fakeHost();
  const requests = focusRequests(host);
  fact('began');
  requests.claim('player-stage-input');
  // The end arrives before the host's answer to a request it declined while the press was still down.
  fact('ended');
  expect(asked).toHaveLength(1);
  asked[0].answer('declined');
  await settle();
  expect(asked).toHaveLength(2);
  asked[1].answer('granted');
  await settle();
  expect(requests.pending()).toBeNull();
});

test('a dropped claim asks no more and ignores its late answer', async () => {
  for (const reason of ['blur', 'background', 'route', 'cancelled', 'teardown']) {
    const { host, asked, fact } = fakeHost();
    const { outcomes, report } = recorder();
    const requests = focusRequests(host, report);
    requests.claim('player-scrub');
    requests.drop(reason);
    asked[0].answer('declined');
    await settle();
    fact('ended');
    expect(asked).toHaveLength(1);
    expect(requests.pending()).toBeNull();
    expect(outcomes).toEqual([['player-scrub', 'dropped', reason]]);
  }
});

test('dropping by target leaves another control\'s claim alone', () => {
  const { host } = fakeHost();
  const requests = focusRequests(host);
  requests.claim('player-scrub');
  requests.drop('cancelled', 'player-stage-input');
  expect(requests.pending()).toBe('player-scrub');
  requests.drop('cancelled', 'player-scrub');
  expect(requests.pending()).toBeNull();
});

test('a newer claim replaces the older one, whose answer is then ignored', async () => {
  const { host, asked, fact } = fakeHost();
  const { outcomes, report } = recorder();
  const requests = focusRequests(host, report);
  requests.claim('player-stage-input');
  requests.claim('player-scrub');
  expect(asked.map(a => a.target)).toEqual(['player-stage-input', 'player-scrub']);
  asked[1].answer('declined');
  await settle();
  // The older request's late grant does not clear the newer claim.
  asked[0].answer('granted');
  await settle();
  expect(requests.pending()).toBe('player-scrub');
  fact('ended');
  expect(asked.map(a => a.target)).toEqual(['player-stage-input', 'player-scrub', 'player-scrub']);
  expect(outcomes).toEqual([['player-scrub', 'declined']]);
});

test('a target the host does not have fails the claim instead of leaving it waiting', async () => {
  const { host, asked, fact } = fakeHost();
  const { outcomes, report } = recorder();
  const requests = focusRequests(host, report);
  requests.claim('player-next');
  asked[0].fail();
  await settle();
  expect(requests.pending()).toBeNull();
  fact('ended');
  expect(asked).toHaveLength(1);
  expect(outcomes).toEqual([['player-next', 'failed']]);
});

test('a host without press facts that always grants needs nothing else', async () => {
  const { host, asked, listeners } = fakeHost({ facts: false });
  const requests = focusRequests(host);
  requests.claim('player-scrub');
  asked[0].answer('granted');
  await settle();
  expect(requests.pending()).toBeNull();
  expect(listeners.size).toBe(0);
});

test('dispose stops listening', () => {
  const { host, listeners } = fakeHost();
  const requests = focusRequests(host);
  requests.claim('player-scrub');
  expect(listeners.size).toBe(1);
  requests.dispose();
  expect(listeners.size).toBe(0);
  expect(requests.pending()).toBeNull();
});

test('the claim hands the host the control\'s view', () => {
  const refs: (FocusTargetRef | null)[] = [];
  const view = { focus() {} };
  const requests = focusRequests({ request: (_target, ref) => { refs.push(ref); return Promise.resolve('granted'); }, onPressFact: () => () => {} });
  requests.claim('player-scrub', view);
  requests.claim('player-toggle');
  expect(refs).toEqual([view, null]);
});

test('a host without press facts grants at once and calls nothing on the view: its focus is the control\'s preferred focus', () => {
  const calls: string[] = [];
  const view = { requestTVFocus: () => calls.push('tv'), focus: () => calls.push('focus') };
  expect(preferFocus()).toBe('granted');
  // Through the shared requests: granted inside the claim (no microtask), no view needed, no focus call.
  const outcomes: string[] = [];
  const requests = focusRequests({ request: preferFocus, onPressFact: () => () => {} }, (target, outcome) => outcomes.push(`${target} ${outcome}`));
  requests.claim('player-stage-input', null);
  expect(outcomes).toEqual(['player-stage-input granted']);
  requests.claim('player-scrub', view);
  expect(outcomes).toEqual(['player-stage-input granted', 'player-scrub granted']);
  expect(calls).toEqual([]);
  expect(requests.pending()).toBe(null);
});

test('an answer given inside the claim may claim or release again from its report (re-entrancy)', () => {
  const asked: string[] = [];
  const outcomes: string[] = [];
  const owner = {};
  let requests: ReturnType<typeof focusRequests>;
  requests = focusRequests({ request: target => { asked.push(target); return 'granted'; }, onPressFact: () => () => {} }, (target, outcome) => {
    outcomes.push(`${target} ${outcome}`);
    // The report claims the next target, then lets its own claim go: both from inside the first claim.
    if (target === 'player-stage-input') { requests.claim('player-scrub', null, owner); requests.release(owner, 'test'); }
  });
  requests.claim('player-stage-input', null, owner);
  expect(asked).toEqual(['player-stage-input', 'player-scrub']);
  expect(outcomes).toEqual(['player-stage-input granted', 'player-scrub granted']);
  expect(requests.pending()).toBe(null);
});

test('a host that throws inside the claim fails it at once', () => {
  const outcomes: string[] = [];
  const requests = focusRequests({ request: () => { throw new Error('no view'); }, onPressFact: () => () => {} }, (target, outcome) => outcomes.push(`${target} ${outcome}`));
  requests.claim('player-scrub');
  expect(outcomes).toEqual(['player-scrub failed']);
});

test('a reset fact (the host lost track of a press) wakes a declined claim; the host decides again', async () => {
  const { host, asked, fact } = fakeHost();
  const requests = focusRequests(host);
  fact('began');
  requests.claim('player-stage-input');
  asked[0].answer('declined');
  await settle();
  fact('reset');
  expect(asked).toHaveLength(2);
  // The host still declines while it does not know the press is up; the next fact asks again.
  asked[1].answer('declined');
  await settle();
  expect(requests.pending()).toBe('player-stage-input');
  fact('began');
  expect(asked).toHaveLength(2);
  fact('ended');
  expect(asked).toHaveLength(3);
});

test('going to the background drops the claim', async () => {
  const { host, asked, fact, backgrounded } = fakeHost();
  const { outcomes, report } = recorder();
  const requests = focusRequests(host, report);
  requests.claim('player-scrub');
  asked[0].answer('declined');
  await settle();
  backgrounded();
  expect(requests.pending()).toBeNull();
  fact('ended');
  expect(asked).toHaveLength(1);
  expect(outcomes).toEqual([['player-scrub', 'declined'], ['player-scrub', 'dropped', 'background']]);
});

test('granted means asked, not that focus moved: the claim is done either way', async () => {
  const { host, asked, fact } = fakeHost();
  const requests = focusRequests(host);
  requests.claim('player-scrub');
  asked[0].answer('granted');
  await settle();
  // Whatever focus did next, no further request follows for this claim.
  fact('began');
  fact('cancelled');
  expect(asked).toHaveLength(1);
  expect(requests.pending()).toBeNull();
});

test('a claim made while nothing is down is granted at once', async () => {
  const { host, asked } = fakeHost();
  const { outcomes, report } = recorder();
  const requests = focusRequests(host, report);
  requests.claim('player-stage-input');
  asked[0].answer('granted');
  await settle();
  expect(asked).toHaveLength(1);
  expect(outcomes).toEqual([['player-stage-input', 'granted']]);
});

test('a declined claim with no press fact after it stays pending and is not asked again', async () => {
  const { host, asked } = fakeHost();
  const requests = focusRequests(host);
  requests.claim('player-stage-input');
  asked[0].answer('declined');
  await settle();
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(asked).toHaveLength(1);
  expect(requests.pending()).toBe('player-stage-input');
});

test('after a reset fact an unrelated press ending asks again, and the host decides each time', async () => {
  // An arrow is held across a Menu press: the host lost the arrow (reset) and must keep declining while it
  // is down, even when another press ends.
  const { host, asked, fact } = fakeHost();
  const requests = focusRequests(host);
  fact('began', 'right');
  requests.claim('player-stage-input');
  asked[0].answer('declined');
  await settle();
  fact('reset', 'none');
  expect(asked).toHaveLength(2);
  asked[1].answer('declined');
  await settle();
  fact('began', 'menu');
  fact('ended', 'menu');
  expect(asked).toHaveLength(3);
  asked[2].answer('declined');
  await settle();
  expect(requests.pending()).toBe('player-stage-input');
  fact('cancelled', 'right');
  expect(asked).toHaveLength(4);
  asked[3].answer('granted');
  await settle();
  expect(requests.pending()).toBeNull();
});

test('a claim dropped while its request is on its way ignores the answer', async () => {
  const { host, asked, fact } = fakeHost();
  const { outcomes, report } = recorder();
  const requests = focusRequests(host, report);
  requests.claim('player-scrub');
  requests.drop('blur');
  asked[0].answer('granted');
  await settle();
  fact('ended');
  expect(asked).toHaveLength(1);
  expect(outcomes).toEqual([['player-scrub', 'dropped', 'blur']]);
});

test('an owner releases only its own claim', async () => {
  const { host, asked } = fakeHost();
  const { outcomes, report } = recorder();
  const requests = focusRequests(host, report);
  const outgoing = {};
  const incoming = {};
  requests.claim('player-close', null, outgoing);
  asked[0].answer('declined');
  await settle();
  requests.claim('player-stage-input', null, incoming);
  requests.release(outgoing, 'teardown');
  expect(requests.pending()).toBe('player-stage-input');
  requests.release(incoming, 'teardown');
  expect(requests.pending()).toBeNull();
  expect(outcomes).toEqual([['player-close', 'declined'], ['player-stage-input', 'dropped', 'teardown']]);
});

test('press facts are heard from creation, before any claim', () => {
  const { host, listeners } = fakeHost();
  focusRequests(host);
  expect(listeners.size).toBe(1);
});
