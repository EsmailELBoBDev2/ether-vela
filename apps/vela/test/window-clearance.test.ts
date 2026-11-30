import { expect, test } from 'bun:test';
import { televisionTopClearance, windowTopClearance } from '../src/window-clearance';

test('full-screen iPad navigation uses the status bar safe area in either orientation', () => {
  const landscape = { width: 1366, height: 1024 };
  const portrait = { width: 1024, height: 1366 };
  expect(windowTopClearance(landscape, landscape, 24, 40)).toBe(24);
  expect(windowTopClearance(portrait, portrait, 24, 40)).toBe(24);
});

test('smaller iPad windows use additional corner clearance when UIKit reports it', () => {
  const display = { width: 1366, height: 1024 };
  expect(windowTopClearance({ width: 900, height: 1024 }, display, 0, 32)).toBe(32);
  expect(windowTopClearance({ width: 1366, height: 900 }, display, 24, 40)).toBe(40);
  expect(windowTopClearance({ width: 900, height: 700 }, display, 24, 12)).toBe(24);
});

test('TV clearance uses the reported safe area, with a title-safe fallback', () => {
  expect(televisionTopClearance(60, 1080)).toBe(60);
  expect(televisionTopClearance(0, 720)).toBe(36);
});
