import { expect, test } from 'bun:test';
import { tvKeyboardEnabled } from '../src/tv-keyboard-preference';

test('a TV without a hardware keyboard gets the on-screen keyboard by default', () => {
  expect(tvKeyboardEnabled(null, false)).toBe(true);
  expect(tvKeyboardEnabled(null, true)).toBe(false);
  expect(tvKeyboardEnabled(null, undefined)).toBe(false);
});

test('the saved keyboard setting wins over the host default', () => {
  expect(tvKeyboardEnabled('0', false)).toBe(false);
  expect(tvKeyboardEnabled('1', true)).toBe(true);
});
