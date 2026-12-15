import { expect, test } from 'bun:test';
import { AUDIO_SHAPING_ALL, audioShapingDefaults, audioShapingDSP, audioShapingRoutes, shapingFor } from '../src/audio/shaping';

test('the player maps shaping controls to an ordered set of processing parameters', () => {
  expect(audioShapingDSP(audioShapingDefaults())).toBeUndefined();
  expect(audioShapingDSP({ dialogueBoost: 'low' })?.dialogueGainDB).toBe(4);
  expect(audioShapingDSP({ dialogueBoost: 'high', nightMode: true, loudness: true }, -30)).toEqual({
    dialogueGainDB: 8,
    loudnessTargetLUFS: -24,
    loudnessGainDB: 6,
    compressor: {
      thresholdDB: -30, ratio: 4, makeupGainDB: 10, attackMilliseconds: 5, releaseMilliseconds: 250, kneeDB: 6,
    },
    limiterDB: -1,
  });
  expect(audioShapingDSP({ loudness: true }, -12)?.loudnessGainDB).toBe(0);
  expect(audioShapingDSP({ loudness: true }, -60)?.loudnessGainDB).toBe(18);
});

test('only server-owned controls appear in the override, including explicit off settings', () => {
  const values = audioShapingDefaults({ nightMode: false, dialogueBoost: 'high', loudness: true });
  expect(shapingFor(values, audioShapingRoutes(AUDIO_SHAPING_ALL, true), 'server')).toEqual({});
  const partial = audioShapingRoutes({ ...AUDIO_SHAPING_ALL, nightMode: false }, true);
  expect(shapingFor(values, partial, 'server')).toEqual({ nightMode: false });
  expect(shapingFor(values, partial, 'client')).toEqual({ dialogueBoost: 'high', loudness: true });
  expect(shapingFor(values, audioShapingRoutes(AUDIO_SHAPING_ALL, true, false), 'server')).toEqual(values);
  expect(audioShapingRoutes(AUDIO_SHAPING_ALL, false, false)).toEqual({
    nightMode: 'unavailable', dialogueBoost: 'unavailable', loudness: 'unavailable',
  });
});
