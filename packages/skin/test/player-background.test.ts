import { expect, test } from 'bun:test';
import { backgroundCheckpoint, liveReturnsToEdge, stopsInBackground } from '../src/widgets/player/background';

test('a playing iPhone or iPad watch keeps its session in the background; a paused one stops', () => {
  expect(stopsInBackground({ os: 'ios', tv: false }, false, 'playing')).toBe(false);
  expect(stopsInBackground({ os: 'ios', tv: false }, true, 'playing')).toBe(true);
});

test('Apple TV and Android stop as they leave the foreground, playing or not; the web never does', () => {
  for (const paused of [false, true]) {
    expect(stopsInBackground({ os: 'ios', tv: true }, paused, 'playing')).toBe(true);
    expect(stopsInBackground({ os: 'android', tv: false }, paused, 'playing')).toBe(true);
    expect(stopsInBackground({ os: 'android', tv: true }, paused, 'playing')).toBe(true);
    expect(stopsInBackground({ os: 'web', tv: false }, paused, 'playing')).toBe(false);
  }
});

test('a failed or ended watch never checkpoints for an automatic return', () => {
  for (const phase of ['failed', 'ended'] as const) {
    expect(stopsInBackground({ os: 'android', tv: true }, false, phase)).toBe(false);
    expect(stopsInBackground({ os: 'ios', tv: false }, true, phase)).toBe(false);
  }
});

test('a live channel back in the foreground plays at the live edge; one the viewer paused waits where it was', () => {
  expect(liveReturnsToEdge(false)).toBe(true);
  expect(liveReturnsToEdge(true)).toBe(false);
});

test('a restarted watch keeps its presented position and its transport state', () => {
  expect(backgroundCheckpoint(42, true, true)).toEqual({ position: 42, paused: true });
  expect(backgroundCheckpoint(42, true, false)).toEqual({ position: 42, paused: false });
  expect(backgroundCheckpoint(0, true, true)).toEqual({ position: 0, paused: true });
  expect(backgroundCheckpoint(0, false, false)).toEqual({ position: undefined, paused: false });
});
