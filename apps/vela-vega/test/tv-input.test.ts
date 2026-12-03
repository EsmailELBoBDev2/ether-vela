import { describe, expect, test } from 'bun:test';
import { createVegaKeyNormalizer, normalizeVegaEventType, type VegaHWEvent } from '../src/tv-input';

describe('normalizeVegaEventType', () => {
  test('maps Kepler media and channel keys to Vela TVEventHandler names', () => {
    expect(normalizeVegaEventType('playpause')).toBe('playPause');
    expect(normalizeVegaEventType('skip_forward')).toBe('fastForward');
    expect(normalizeVegaEventType('skip_backward')).toBe('rewind');
    expect(normalizeVegaEventType('fast_forward')).toBe('fastForward');
    expect(normalizeVegaEventType('channel_up')).toBe('channelUp');
    expect(normalizeVegaEventType('channel_down')).toBe('channelDown');
    expect(normalizeVegaEventType('right')).toBe('right');
    expect(normalizeVegaEventType('select')).toBe('select');
  });
});

describe('createVegaKeyNormalizer', () => {
  test('emits a directional tap once on release without firing a long-press', async () => {
    const seen: VegaHWEvent[] = [];
    const normalizer = createVegaKeyNormalizer({ emit: e => seen.push(e), holdDelayMs: 50, repeatIntervalMs: 30 });
    normalizer.handle({ eventType: 'right', eventKeyAction: 0 });
    expect(seen).toEqual([]);
    normalizer.handle({ eventType: 'right', eventKeyAction: 1 });
    expect(seen).toEqual([{ eventType: 'right', eventKeyAction: 1 }]);
    await new Promise(resolve => setTimeout(resolve, 70));
    expect(seen).toEqual([{ eventType: 'right', eventKeyAction: 1 }]);
    normalizer.reset();
  });

  test('promotes a held directional key to long-press press/release without a trailing tap', async () => {
    const seen: VegaHWEvent[] = [];
    const normalizer = createVegaKeyNormalizer({ emit: e => seen.push(e), holdDelayMs: 30, repeatIntervalMs: 30 });
    normalizer.handle({ eventType: 'down', eventKeyAction: 0 });
    await new Promise(resolve => setTimeout(resolve, 55));
    expect(seen).toEqual([{ eventType: 'longDown', eventKeyAction: 0 }]);
    normalizer.handle({ eventType: 'down', eventKeyAction: 1 });
    expect(seen).toEqual([
      { eventType: 'longDown', eventKeyAction: 0 },
      { eventType: 'longDown', eventKeyAction: 1 },
    ]);
    normalizer.reset();
  });

  test('promotes native key-down repeat events to long-press immediately', () => {
    const seen: VegaHWEvent[] = [];
    const normalizer = createVegaKeyNormalizer({ emit: e => seen.push(e), holdDelayMs: 500 });
    normalizer.handle({ eventType: 'left', eventKeyAction: 0 });
    normalizer.handle({ eventType: 'left', eventKeyAction: 0 });
    expect(seen).toEqual([{ eventType: 'longLeft', eventKeyAction: 0 }]);
    normalizer.handle({ eventType: 'left', eventKeyAction: 1 });
    expect(seen).toEqual([
      { eventType: 'longLeft', eventKeyAction: 0 },
      { eventType: 'longLeft', eventKeyAction: 1 },
    ]);
    normalizer.reset();
  });

  test('repeats held fastForward/rewind keys and stops on release', async () => {
    const seen: VegaHWEvent[] = [];
    const normalizer = createVegaKeyNormalizer({ emit: e => seen.push(e), holdDelayMs: 25, repeatIntervalMs: 20 });
    normalizer.handle({ eventType: 'skip_forward', eventKeyAction: 0 });
    await new Promise(resolve => setTimeout(resolve, 75));
    normalizer.handle({ eventType: 'skip_forward', eventKeyAction: 1 });
    const count = seen.length;
    expect(count).toBeGreaterThanOrEqual(2);
    expect(seen.every(e => e.eventType === 'fastForward' && e.eventKeyAction === 1)).toBe(true);
    await new Promise(resolve => setTimeout(resolve, 40));
    expect(seen.length).toBe(count);
    normalizer.reset();
  });

  test('passes non-directional events through with normalized names', () => {
    const seen: VegaHWEvent[] = [];
    const normalizer = createVegaKeyNormalizer({ emit: e => seen.push(e) });
    normalizer.handle({ eventType: 'playpause', eventKeyAction: 0 });
    normalizer.handle({ eventType: 'playpause', eventKeyAction: 1 });
    normalizer.handle({ eventType: 'channel_up', eventKeyAction: 1 });
    expect(seen).toEqual([
      { eventType: 'playPause', eventKeyAction: 0 },
      { eventType: 'playPause', eventKeyAction: 1 },
      { eventType: 'channelUp', eventKeyAction: 1 },
    ]);
    normalizer.reset();
  });

  test('reset releases active long-press holds cleanly', async () => {
    const seen: VegaHWEvent[] = [];
    const normalizer = createVegaKeyNormalizer({ emit: e => seen.push(e), holdDelayMs: 20 });
    normalizer.handle({ eventType: 'up', eventKeyAction: 0 });
    await new Promise(resolve => setTimeout(resolve, 40));
    normalizer.reset();
    expect(seen).toEqual([
      { eventType: 'longUp', eventKeyAction: 0 },
      { eventType: 'longUp', eventKeyAction: 1 },
    ]);
  });
});
