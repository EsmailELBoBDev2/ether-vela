import { expect, test } from 'bun:test';
import { handOff, playerElsewhere, timelineAskBy, timelineByRequest, timelineFocus } from '../src/widgets/player/hand-off';
import { backHolds } from '../src/back-holds';
import { preferFocus } from '../src/tv-focus';
import { focusRequests } from '../src/widgets/player/focus-request';
import { PICTURE_TEST_ID, SCRUBBER_TEST_ID } from '../src/widgets/player/remote-actions';

const idle = { hiding: false };
const hiding = { hiding: true };

test('Back starts the hand-off: the picture asks once laid out, or at once when it already is', () => {
  expect(handOff(idle, { type: 'back', laidOut: false, waits: true })).toEqual({ hiding: true });
  expect(handOff(idle, { type: 'back', laidOut: true, waits: true })).toEqual({ hiding: true, claim: 'picture' });
  expect(handOff(hiding, { type: 'laidOut' })).toEqual({ hiding: true, claim: 'picture' });
  // A layout with no hand-off asks nothing.
  expect(handOff(idle, { type: 'laidOut' })).toEqual({ hiding: false });
});

test('on a host that does not wait for presses, Back claims the picture and hides in the same step', () => {
  // The picture is not mounted yet there; its focus is its preferred focus as it mounts (the host's operation).
  expect(handOff(idle, { type: 'back', laidOut: false, waits: false })).toEqual({ hiding: false, claim: 'picture', hide: true });
  expect(handOff(idle, { type: 'back', laidOut: true, waits: false })).toEqual({ hiding: false, claim: 'picture', hide: true });
});

test('carried out as the chrome does, the at-once grant re-enters the hand-off harmlessly: one hide, nothing pending', () => {
  let state = { hiding: false };
  const hides: string[] = [];
  const owner = {};
  const run = (event: Parameters<typeof handOff>[1]) => {
    const step = handOff(state, event);
    state = { hiding: step.hiding };
    if (step.release) requests.release(owner, 'hand-off');
    if (step.claim === 'picture') requests.claim(PICTURE_TEST_ID, null, owner);
    if (step.hide) hides.push(event.type);
  };
  const requests = focusRequests({ request: preferFocus, onPressFact: () => () => {} }, (target, outcome) => run({ type: 'outcome', target, outcome }));
  run({ type: 'back', laidOut: false, waits: false });
  expect(hides).toEqual(['back']);
  expect(state).toEqual({ hiding: false });
  expect(requests.pending()).toBe(null);
});

test('the picture\'s answer: granted, failed or dropped hides; declined waits', () => {
  for (const outcome of ['granted', 'failed', 'dropped'] as const) {
    expect(handOff(hiding, { type: 'outcome', target: PICTURE_TEST_ID, outcome })).toEqual({ hiding: false, hide: true });
  }
  expect(handOff(hiding, { type: 'outcome', target: PICTURE_TEST_ID, outcome: 'declined' })).toEqual({ hiding: true });
});

test('an answer with no hand-off, or for another target, does nothing (completion is idempotent)', () => {
  expect(handOff(idle, { type: 'outcome', target: PICTURE_TEST_ID, outcome: 'granted' })).toEqual({ hiding: false });
  // Our own release reports `dropped` after hiding is off: no second hide.
  expect(handOff(idle, { type: 'outcome', target: PICTURE_TEST_ID, outcome: 'dropped' })).toEqual({ hiding: false });
  expect(handOff(hiding, { type: 'outcome', target: 'player-toggle', outcome: 'granted' })).toEqual({ hiding: true });
});

test('a panel, Up Next, a failure, playback ending, a route blur or the picture going away ends the hand-off without hiding', () => {
  expect(handOff(hiding, { type: 'interrupt', pending: PICTURE_TEST_ID })).toEqual({ hiding: false, release: true, unkeep: true });
  expect(handOff(idle, { type: 'interrupt', pending: null })).toEqual({ hiding: false, unkeep: true });
});

test('an interrupt also ends a timeline hand-off: its waiting request goes and the picture is no longer kept', () => {
  // A declined timeline request must not retry behind a panel or after the route lost focus.
  expect(handOff(idle, { type: 'interrupt', pending: SCRUBBER_TEST_ID })).toEqual({ hiding: false, releaseTimeline: true, unkeep: true });
  // While the player is elsewhere, the timeline takes no fresh request.
  expect(handOff(idle, { type: 'timelineAsk', kept: true, elsewhere: true })).toEqual({ hiding: false });
});

test('the player is elsewhere on a route blur and when a panel opens, among the rest', () => {
  const here = { upNext: false, failed: false, info: false, menuOpen: false, routeFocused: true, ended: false };
  expect(playerElsewhere(here)).toBe(false);
  expect(playerElsewhere({ ...here, routeFocused: false })).toBe(true);
  expect(playerElsewhere({ ...here, menuOpen: true })).toBe(true);
  expect(playerElsewhere({ ...here, info: true })).toBe(true);
  expect(playerElsewhere({ ...here, upNext: true })).toBe(true);
  expect(playerElsewhere({ ...here, failed: true })).toBe(true);
  expect(playerElsewhere({ ...here, ended: true })).toBe(true);
});

test('without press identity, a second hardware Back within the same-press window still reaches the player: it exits', () => {
  // back-holds.ts dedupes a screen removal after a handled press (SAME_PRESS_MS) only when no press fact tells
  // it apart (back-identity.test.ts); hardware Back events always reach the holds.
  const listeners = new Set<() => boolean>();
  let clock = 0;
  const holds = backHolds({
    listen: handler => { listeners.add(handler); return () => listeners.delete(handler); },
    now: () => clock, later: () => 0, cancel: () => {},
  });
  const press = () => [...listeners].reverse().some(handler => handler());
  let state = { hiding: false };
  const steps: unknown[] = [];
  holds.hold(() => { const step = handOff(state, { type: 'back', laidOut: true, waits: true }); state = { hiding: step.hiding }; steps.push(step); return !step.exit; }, { route: true });
  expect(press()).toBe(true);
  // The same press reaching the native stack is taken for it; the screen stays.
  expect(holds.fromNavigation()).toBe(true);
  clock += 200;
  // The second press: the hold declines it (exit), so Back goes on to leave the screen.
  expect(press()).toBe(false);
  expect(steps).toEqual([{ hiding: true, claim: 'picture' }, { hiding: false, release: true, exit: true }]);
});

test('the controls hidden another way (background, idle) end the hand-off and let its claim go', () => {
  expect(handOff(hiding, { type: 'hidden' })).toEqual({ hiding: false, release: true });
  expect(handOff(idle, { type: 'hidden' })).toEqual({ hiding: false });
});

test('a second, distinct Back during the hand-off lets the claim go and exits', () => {
  expect(handOff(hiding, { type: 'back', laidOut: true, waits: true })).toEqual({ hiding: false, release: true, exit: true });
  expect(handOff(hiding, { type: 'back', laidOut: false, waits: true })).toEqual({ hiding: false, release: true, exit: true });
});

test('the timeline asks only while the picture is kept and no hand-off to the picture runs', () => {
  expect(handOff(idle, { type: 'timelineAsk', kept: true, elsewhere: false })).toEqual({ hiding: false, claim: 'timeline' });
  // A step set kept, then Back ran before the timeline laid out: the timeline must not replace the picture's claim.
  expect(handOff(hiding, { type: 'timelineAsk', kept: true, elsewhere: false })).toEqual({ hiding: true });
  expect(handOff(idle, { type: 'timelineAsk', kept: false, elsewhere: false })).toEqual({ hiding: false });
});

test('the timeline\'s claim: let go when the kept picture goes; a failed or dropped one lets the picture go', () => {
  expect(handOff(idle, { type: 'keptGone', pending: SCRUBBER_TEST_ID })).toEqual({ hiding: false, releaseTimeline: true });
  expect(handOff(idle, { type: 'keptGone', pending: PICTURE_TEST_ID })).toEqual({ hiding: false });
  expect(handOff(idle, { type: 'keptGone', pending: null })).toEqual({ hiding: false });
  for (const outcome of ['failed', 'dropped'] as const) {
    expect(handOff(idle, { type: 'outcome', target: SCRUBBER_TEST_ID, outcome })).toEqual({ hiding: false, unkeep: true });
  }
  expect(handOff(idle, { type: 'outcome', target: SCRUBBER_TEST_ID, outcome: 'granted' })).toEqual({ hiding: false });
  expect(handOff(idle, { type: 'outcome', target: SCRUBBER_TEST_ID, outcome: 'declined' })).toEqual({ hiding: false });
});

test('the timeline asks once per reveal, when both laid out and preferred, in either order, and only by request', () => {
  const asks: string[] = [];
  const ask = timelineAskBy(() => asks.push('ask'));
  ask.update({ preferred: true, laidOut: false });
  expect(asks).toEqual([]);
  ask.update({ preferred: true, laidOut: true });
  expect(asks).toEqual(['ask']);
  // A resize lays it out again: no second ask.
  ask.update({ preferred: true, laidOut: true });
  expect(asks).toEqual(['ask']);
  // A new reveal asks again; laid out first, then preferred.
  ask.update({ preferred: false, laidOut: true });
  ask.update({ preferred: true, laidOut: true });
  expect(asks).toEqual(['ask', 'ask']);
});

test('the timeline\'s branch is taken as the reveal starts and kept until it ends', () => {
  // Kept reveal: by request, and staying so when the context goes mid-reveal (no preferred focus turning on).
  expect(timelineByRequest(false, true, true)).toBe(true);
  expect(timelineByRequest(true, true, false)).toBe(true);
  // Ordinary reveal: preferred focus, as before.
  expect(timelineByRequest(false, true, false)).toBe(false);
  // The reveal ended: reset.
  expect(timelineByRequest(true, false, true)).toBe(false);
});

test('a timeline reveal is focused one way per host: by request from the kept picture, otherwise by its preferred focus', () => {
  // Apple TV, the picture kept: asked through the request, not preferred.
  expect(timelineFocus(true, true, true)).toEqual({ prefer: false, ask: true, claimAtOnce: false });
  // Apple TV, any other reveal: its preferred focus as it mounts, as before.
  expect(timelineFocus(true, false, true)).toEqual({ prefer: true, ask: false, claimAtOnce: false });
  // A host that does not wait for presses (Android TV, Vega): the same preferred focus at mount, and the claim
  // through the requests, granted at once with no focus call.
  expect(timelineFocus(true, false, false)).toEqual({ prefer: true, ask: false, claimAtOnce: true });
  // Not preferred (web, a hidden bar, blocked): nothing.
  for (const waits of [true, false]) expect(timelineFocus(false, false, waits)).toEqual({ prefer: false, ask: false, claimAtOnce: false });
});
