import { expect, test } from 'bun:test';
import { playerAudio } from '../src/vega/audio';

test('Vega forwards explicit mute and toggle commands without losing the volume', () => {
  const audible = { volume: 0.4, muted: false };
  const muted = playerAudio(audible, { id: 1, type: 'mute', muted: true });
  expect(muted).toEqual({ volume: 0.4, muted: true });
  expect(playerAudio(muted, { id: 2, type: 'mute' })).toEqual(audible);
  expect(playerAudio(muted, { id: 3, type: 'mute', muted: false })).toEqual(audible);
});

test('raising Vega volume unmutes the player and invalid volume is rejected', () => {
  const muted = { volume: 1, muted: true };
  expect(playerAudio(muted, { id: 1, type: 'volume', value: 0 })).toEqual({ volume: 0, muted: true });
  expect(playerAudio(muted, { id: 2, type: 'volume', value: 0.25 })).toEqual({ volume: 0.25, muted: false });
  for (const value of [NaN, -1, 2]) {
    expect(() => playerAudio(muted, { id: 3, type: 'volume', value })).toThrow('Volume outside 0–1');
  }
});
