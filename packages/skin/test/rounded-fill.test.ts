import { expect, test } from 'bun:test';
import { roundedFill } from '../src/rounded-fill';

test('adding fill to an unfilled view changes both the color and the radius', () => {
  for (const clear of [undefined, 'transparent']) {
    const inactive = roundedFill(12, clear);
    const active = roundedFill(12, '#f2eee7');
    expect(inactive.backgroundColor).toBe(clear);
    expect(inactive.borderRadius).toBeUndefined();
    expect(active.backgroundColor).toBe('#f2eee7');
    expect(active.borderRadius).toBe(12);
  }
});

test('switching between visible fills keeps the radius', () => {
  expect(roundedFill(12, 'rgba(242, 238, 231, 0.25)').borderRadius).toBe(12);
  expect(roundedFill(12, '#f2eee7').borderRadius).toBe(12);
});
