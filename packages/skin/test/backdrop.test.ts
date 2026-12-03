import { expect, test } from 'bun:test';
import { needsBackdropTreatment } from '../src/backdrop';

test('a cover backdrop is softened only when the frame substantially enlarges its source', () => {
  const frame = { width: 1440, height: 640 };
  expect(needsBackdropTreatment({ width: 256, height: 240 }, frame)).toBe(true);
  expect(needsBackdropTreatment({ width: 1920, height: 1080 }, frame)).toBe(false);
  expect(needsBackdropTreatment({ width: 1920, height: 200 }, frame)).toBe(true);
  expect(needsBackdropTreatment({ width: 0, height: 0 }, frame)).toBe(false);
  expect(needsBackdropTreatment({ width: 256, height: 240 }, { width: 360, height: 300 })).toBe(false);
});
