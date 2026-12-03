import { expect, test } from 'bun:test';
import { validatedActivePicture } from '../src/discovery/preview';

test('invalid, unknown and full-frame picture metadata use the normal preview', () => {
  const rect = { x: 0, y: 0.1, width: 1, height: 0.75 };
  expect(validatedActivePicture(rect)).toEqual(rect);
  for (const value of [undefined, { ...rect, x: -0.1 }, { ...rect, y: 0.5 }, { ...rect, width: 0 },
    { ...rect, height: Infinity }, { x: 0, y: 0, width: 1, height: 1 }]) {
    expect(validatedActivePicture(value)).toBeUndefined();
  }
});
