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

test('shown pinned stats take one Back after the menu, Info and the controls, then Back leaves', () => {
  // Android TV: menu, Info, the controls, then the stats.
  expect(playerBackAction(true, true, false, true, true)).toBe('menu');
  expect(playerBackAction(true, false, true, true, true)).toBe('info');
  expect(playerBackAction(true, false, false, true, true)).toBe('controls');
  expect(playerBackAction(true, false, false, false, true)).toBe('stats');
  // Elsewhere, and on a launch that Back leaves (no controls step): the stats, then leave.
  expect(playerBackAction(true, false, false, false, false)).toBe('exit');
  // A covered watch never takes Back for them.
  expect(playerBackAction(false, false, false, false, true)).toBe('exit');
});
