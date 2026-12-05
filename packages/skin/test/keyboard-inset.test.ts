import { expect, test } from 'bun:test';
import { keyboardFormScrollDelta, keyboardInset, keyboardScrollDelta } from '../src/keyboard-inset';

const portrait = { x: 0, y: 0, width: 400, height: 800 };
const docked = { x: 0, y: 510, width: 400, height: 290 };

test('a docked keyboard takes space from an overlapping viewport', () => {
  expect(keyboardInset(portrait, docked)).toBe(290);
  expect(keyboardInset({ ...portrait, y: 24, height: 752 }, docked)).toBe(266);
  expect(keyboardInset(portrait, undefined)).toBe(0);
});

test('a viewport already resized by the host reserves only residual overlap', () => {
  expect(keyboardInset({ ...portrait, height: 510 }, docked)).toBe(0);
  expect(keyboardInset({ ...portrait, height: 525 }, docked)).toBe(15);
});

test('only surfaces intersecting the keyboard are inset', () => {
  const floating = { x: 430, y: 400, width: 220, height: 250 };
  expect(keyboardInset(portrait, floating)).toBe(0);
  expect(keyboardInset({ x: 425, y: 30, width: 375, height: 550 }, floating)).toBe(180);
  expect(keyboardInset({ ...portrait, y: 810 }, docked)).toBe(0);
  expect(keyboardInset(portrait, { ...docked, height: 0 })).toBe(0);
});

test('scrolling reveals a focused field in a compact keyboard viewport', () => {
  expect(keyboardScrollDelta(180, 48, 32, 210)).toBe(18);
  expect(keyboardScrollDelta(125, 48, 32, 210)).toBe(0);
  expect(keyboardScrollDelta(20, 48, 32, 210)).toBe(-12);
  expect(keyboardScrollDelta(10, 240, 32, 210)).toBe(-22);
});

test('landscape applies the keyboard frame in the surface coordinate space', () => {
  const surface = { x: 24, y: 0, width: 796, height: 390 };
  const keyboard = { x: 24, y: 160.5, width: 796, height: 229.5 };
  expect(keyboardInset(surface, keyboard)).toBe(230);
  expect(keyboardInset({ ...surface, height: 160 }, keyboard)).toBe(0);
});

test('a newly laid out action moves up with the focused field if both fit', () => {
  const field = { top: 68, height: 44 };
  expect(keyboardFormScrollDelta(field, undefined, 8, 160)).toBe(0);
  expect(keyboardFormScrollDelta(field, { top: 162, height: 46 }, 8, 160)).toBe(48);
  expect(keyboardFormScrollDelta({ top: 4, height: 44 }, { top: 98, height: 46 }, 8, 148)).toBe(-4);
});

test('when the pair cannot fit, reveal the field without scrolling it away to show the action', () => {
  const action = { top: 162, height: 46 };
  expect(keyboardFormScrollDelta({ top: 68, height: 44 }, action, 8, 120)).toBe(0);
  expect(keyboardFormScrollDelta({ top: 4, height: 44 }, action, 8, 120)).toBe(-4);
});
