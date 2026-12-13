import { expect, test } from 'bun:test';
import { handOff, timelineAskBy, timelineByRequest } from '../src/widgets/player/hand-off';
import { PICTURE_TEST_ID, SCRUBBER_TEST_ID } from '../src/widgets/player/remote-actions';

const idle = { hiding: false };
const hiding = { hiding: true };

test('Back starts the hand-off: the picture asks once laid out, or at once when it already is', () => {
  expect(handOff(idle, { type: 'back', laidOut: false })).toEqual({ hiding: true });
  expect(handOff(idle, { type: 'back', laidOut: true })).toEqual({ hiding: true, claim: 'picture' });
  expect(handOff(hiding, { type: 'laidOut' })).toEqual({ hiding: true, claim: 'picture' });
  // A layout with no hand-off asks nothing.
  expect(handOff(idle, { type: 'laidOut' })).toEqual({ hiding: false });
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
  expect(handOff(hiding, { type: 'interrupt' })).toEqual({ hiding: false, release: true });
  expect(handOff(idle, { type: 'interrupt' })).toEqual({ hiding: false });
});

test('the controls hidden another way (background, idle) end the hand-off and let its claim go', () => {
  expect(handOff(hiding, { type: 'hidden' })).toEqual({ hiding: false, release: true });
  expect(handOff(idle, { type: 'hidden' })).toEqual({ hiding: false });
});

test('a second Back during the hand-off lets the claim go and hides the old way', () => {
  expect(handOff(hiding, { type: 'back', laidOut: true })).toEqual({ hiding: false, release: true, hide: true });
  expect(handOff(hiding, { type: 'back', laidOut: false })).toEqual({ hiding: false, release: true, hide: true });
});

test('the timeline asks only while the picture is kept and no hand-off to the picture runs', () => {
  expect(handOff(idle, { type: 'timelineAsk', kept: true })).toEqual({ hiding: false, claim: 'timeline' });
  // A step set kept, then Back ran before the timeline laid out: the timeline must not replace the picture's claim.
  expect(handOff(hiding, { type: 'timelineAsk', kept: true })).toEqual({ hiding: true });
  expect(handOff(idle, { type: 'timelineAsk', kept: false })).toEqual({ hiding: false });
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
