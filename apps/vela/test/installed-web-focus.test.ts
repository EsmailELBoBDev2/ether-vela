import { expect, test } from 'bun:test';
import { nextDirectionalTarget } from '../src/installed-web-focus';

test('a directional press prefers the same row and skips controls behind it', () => {
  const origin = { x: 100, y: 100 };
  const sameRow = { x: 170, y: 100 };
  const diagonal = { x: 120, y: 150 };
  const behind = { x: 90, y: 100 };
  const targets = [diagonal, behind, sameRow];
  expect(nextDirectionalTarget(origin, 'ArrowRight', targets, p => p)).toBe(sameRow);
  expect(nextDirectionalTarget(origin, 'ArrowLeft', targets, p => p)).toBe(behind);
  expect(nextDirectionalTarget(origin, 'ArrowUp', targets, p => p)).toBeUndefined();
});
