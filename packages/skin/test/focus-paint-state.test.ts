import { expect, test } from 'bun:test';
import { paintsFocus } from '../src/focus-paint-state';

test('a late JS blur cannot hide a card that already regained native focus', () => {
  expect(paintsFocus(true, false, false, false)).toBe(true);
  expect(paintsFocus(false, true, false, false)).toBe(false);
});

test('focus uses capture events until native events arrive and hides behind a menu', () => {
  expect(paintsFocus(null, true, false, false)).toBe(true);
  expect(paintsFocus(null, false, false, false)).toBe(false);
  expect(paintsFocus(false, false, true, false)).toBe(true);
  expect(paintsFocus(true, true, true, true)).toBe(false);
});
