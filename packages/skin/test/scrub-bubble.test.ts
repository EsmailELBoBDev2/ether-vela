// The scrub bubble (time and trickplay frame) sits centred over its target but never past
// either end of the timeline.
import { expect, test } from 'bun:test';
import { bubbleLeft, raiseTransportLayer, scrubPreviewClearance } from '../src/widgets/player/present';

test('the bubble centres on its target and stays over the timeline at both ends', () => {
  expect(bubbleLeft(0.5, 1000, 176)).toBe(412);
  expect(bubbleLeft(0.01, 1000, 176)).toBe(0);
  expect(bubbleLeft(0.99, 1000, 176)).toBe(824);
  // A timeline narrower than the bubble starts it at the timeline's start.
  expect(bubbleLeft(0.5, 100, 176)).toBe(0);
  expect(bubbleLeft(0.5, 0, 176)).toBe(0);
});

test('preview clearance includes the label and only reserves a frame gap when a frame is shown', () => {
  expect(scrubPreviewClearance(8, 23, 0, 6)).toBe(31);
  expect(scrubPreviewClearance(8, 23, 99, 6)).toBe(136);
});

test('the TV transport layer stays raised from bar reveal through preview dismissal', () => {
  for (const clearance of [0, 31, 136, 0]) {
    expect(raiseTransportLayer(true, true, clearance)).toBe(true);
  }
  expect(raiseTransportLayer(true, false, 136)).toBe(false);
});

test('the non-TV transport layer rises only while the visible bar has a preview', () => {
  expect(raiseTransportLayer(false, true, 0)).toBe(false);
  expect(raiseTransportLayer(false, true, 136)).toBe(true);
  expect(raiseTransportLayer(false, false, 136)).toBe(false);
});
