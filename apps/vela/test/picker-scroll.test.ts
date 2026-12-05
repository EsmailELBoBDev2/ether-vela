import { expect, test } from 'bun:test';
import { pickerRevealOffset } from '../src/picker-scroll';

test('keeps the scroll position when the focused card and its padding fit', () => {
  expect(pickerRevealOffset({ y: 140, height: 100 }, { y: 120, height: 140 }, 10)).toBe(120);
});

test('reveals a focused card above or below the viewport with room around the outline', () => {
  expect(pickerRevealOffset({ y: 10, height: 100 }, { y: 50, height: 150 }, 10)).toBe(0);
  expect(pickerRevealOffset({ y: 200, height: 100 }, { y: 120, height: 180 }, 10)).toBe(130);
});

test('shows the start of a focused card that is taller than the viewport', () => {
  expect(pickerRevealOffset({ y: 160, height: 200 }, { y: 120, height: 180 }, 10)).toBe(150);
  expect(pickerRevealOffset({ y: 160, height: 200 }, { y: 150, height: 180 }, 10)).toBe(150);
});
