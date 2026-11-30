import { expect, test } from 'bun:test';
import { discFrame, discKey, discPointer } from '../src/disc/input';

test('disc input maps menu, colour, number and transport keys without consuming unrelated keys', () => {
  expect(discKey('ArrowDown')).toBe('down');
  expect(discKey('Home')).toBe('topMenu');
  expect(discKey('menu')).toBe('popupMenu');
  expect(discKey('ColorF1Green')).toBe('green');
  expect(discKey('7')).toBe('digit7');
  expect(discKey('stop')).toBe('stop');
  expect(discKey('Escape')).toBeUndefined();
  expect(discKey('toString')).toBeUndefined();
});

test('pointer coordinates are relative to the fitted stream picture', () => {
  const frame = discFrame({ width: 1000, height: 800 }, { width: 1920, height: 1080 });
  expect(frame).toEqual({ width: 1000, height: 562.5, left: 0, top: 118.75 });
  expect(discPointer(250, 281.25, frame)).toEqual({ x: 0.25, y: 0.5 });
  expect(discPointer(1000, 562.5, frame)).toEqual({ x: 1, y: 1 });
  expect(discPointer(500, -1, frame)).toBeUndefined();
});
