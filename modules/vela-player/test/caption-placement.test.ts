import { expect, test } from 'bun:test';
import { captionDisplacement } from '../web/engine/universal/subtitles/caption-placement';

const picture = { y: 20, height: 200 };
const available = { y: 65, height: 100 };

test('only cues that intersect their reserved edge translate', () => {
  expect(captionDisplacement('top', 30, 50, picture, available)).toBe(35);
  expect(captionDisplacement('top', 75, 95, picture, available)).toBe(0);
  expect(captionDisplacement('bottom', 180, 200, picture, available)).toBe(-35);
  expect(captionDisplacement(undefined, 30, 50, picture, available)).toBe(0);
  expect(captionDisplacement('top', 30, 50, picture, picture)).toBe(0);
});

test('oversized cues retain their size and stop at the opposite picture edge', () => {
  expect(captionDisplacement('top', 30, 210, picture, available)).toBe(10);
  expect(captionDisplacement('bottom', 30, 210, picture, available)).toBe(-10);
});
