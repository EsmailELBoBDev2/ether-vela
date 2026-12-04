import { expect, test } from 'bun:test';
import { paramInputFocusDestination } from '../src/blocks/param-input-focus';

test('arrow keys move between a screen field and the control below it', () => {
  const fields = [false, true, false, false];
  expect(paramInputFocusDestination(1, fields, 'ArrowDown')).toBe(2);
  expect(paramInputFocusDestination(2, fields, 'ArrowUp')).toBe(1);
  expect(paramInputFocusDestination(1, fields, 'ArrowLeft')).toBe(-1);
  expect(paramInputFocusDestination(3, fields, 'ArrowUp')).toBe(-1);
  expect(paramInputFocusDestination(0, [true], 'ArrowDown')).toBe(-1);
});
