import { describe, expect, test } from 'bun:test';
import { wheelDestination } from '../src/web-wheel';

describe('web wheel destination', () => {
  test('extends the running animation without losing notches', () => {
    const first = wheelDestination(0, 100, 0, 400, 0);
    expect(wheelDestination(18, 100, 0, 400, 60, first).target).toBe(200);
  });

  test('starts at the current offset after a reversal or a pause', () => {
    const first = wheelDestination(200, 100, 0, 400, 0);
    expect(wheelDestination(220, -100, 0, 400, 60, first).target).toBe(120);
    expect(wheelDestination(270, 50, 0, 400, 300, first).target).toBe(320);
  });

  test('respects the end of the scroll range in either direction', () => {
    expect(wheelDestination(350, 100, 0, 400, 0).target).toBe(400);
    expect(wheelDestination(-45, -100, -100, 0, 0).target).toBe(-100);
  });
});
