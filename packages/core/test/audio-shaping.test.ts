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

test('the local loudness meter uses BS.1770 reference filters and only lifts quiet sources', () => {
  const meter = audioShapingDSP({ loudness: true })?.loudnessMeter;
  expect(meter).toBeDefined();
  const at48k = meter!.coefficients[48000]!;
  const reference = [
    [1.53512486, -2.69169619, 1.19839281, -1.69065929, 0.73248077],
    [1, -2, 1, -1.99004745, 0.99007225],
  ];
  reference.forEach((stage, i) => stage.forEach((value, j) => expect(at48k[i]![j]).toBeCloseTo(value, 7)));
  expect(meter!.coefficients[44100]).not.toEqual(at48k);
  expect(meter!.absoluteGateLUFS).toBe(-70);
  expect(meter!.relativeGateDB).toBe(10);
  expect(meter!.maxGainDB).toBe(18);
  expect(audioShapingDSP({ loudness: true }, -24)?.loudnessMeter).toBeUndefined();
});
