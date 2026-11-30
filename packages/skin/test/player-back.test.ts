import { expect, test } from 'bun:test';
import { playerBackAction } from '../src/widgets/player/back-action';

test('Back closes a menu before the info card and the controls', () => {
  expect(playerBackAction(true, true, true, true)).toBe('menu');
  expect(playerBackAction(true, true, false, true)).toBe('menu');
  expect(playerBackAction(true, false, true, true)).toBe('info');
  expect(playerBackAction(true, false, true, false)).toBe('info');
  expect(playerBackAction(true, false, false, true)).toBe('controls');
  expect(playerBackAction(true, false, false, false)).toBe('exit');
});

test('a watch covered by another route ignores Back', () => {
  expect(playerBackAction(false, true, true, true)).toBe('exit');
});
