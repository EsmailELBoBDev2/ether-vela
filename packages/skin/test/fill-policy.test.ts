import { expect, test } from 'bun:test';
import { sameOpaqueFill } from '../src/fill-policy';

test('the backing replaces only an equivalent opaque fill', () => {
  expect(sameOpaqueFill('#123', 'rgb(17, 34, 51)')).toBe(true);
  expect(sameOpaqueFill('#11223380', '#11223380')).toBe(false);
  expect(sameOpaqueFill('#112234', '#112233')).toBe(false);
  expect(sameOpaqueFill(undefined, '#112233')).toBe(false);
});
