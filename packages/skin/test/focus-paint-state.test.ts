import { expect, test } from 'bun:test';
import { focusMotionChanges, outlineOpacity, paintsFocus } from '../src/focus-paint-state';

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

test('the host receives the skin’s focused and blurred opacity alongside React’s paint', () => {
  expect(outlineOpacity(true, true, false, false, false)).toEqual({ opacity: 0, native: { blurred: 0, focused: 1 } });
  expect(outlineOpacity(true, false, true, false, false)).toEqual({ opacity: 0, native: { blurred: 1, focused: 0 } });
  expect(outlineOpacity(true, true, true, false, true)).toEqual({ opacity: 0, native: { blurred: 0, focused: 0 } });
  expect(outlineOpacity(true, true, false, true, false)).toEqual({ opacity: 1, native: { blurred: 1, focused: 1 } });
});

test('without the capability the skin still paints the outline from React focus', () => {
  expect(outlineOpacity(false, true, true, false, false)).toEqual({ opacity: 1 });
  expect(outlineOpacity(false, true, false, false, false)).toEqual({ opacity: 0 });
});

test('an outline-only focus change leaves the artwork frame motion alone', () => {
  const idle = { opacity: 1, transform: [] };
  expect(focusMotionChanges(idle, { opacity: 1, transform: [] })).toBe(false);
  expect(focusMotionChanges(idle, { opacity: 0.8, transform: [] })).toBe(true);
  expect(focusMotionChanges(idle, { opacity: 1, transform: [{ scale: 1.05 }] })).toBe(true);
});
