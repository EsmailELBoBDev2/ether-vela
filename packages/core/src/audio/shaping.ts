import type { AudioShaping, AudioShapingCapabilities, Loudness } from '@vela/protocol/types';
import { LOUDNESS_METER, PROGRAMME_LOUDNESS, loudnessLiftDB } from './programme-loudness';

export const AUDIO_SHAPING_OFF: AudioShaping = { nightMode: false, dialogueBoost: 'off', loudness: false };
export const AUDIO_SHAPING_ALL: AudioShapingCapabilities = { nightMode: true, dialogueBoost: true, loudness: true };
export const AUDIO_SHAPING_KEYS = ['nightMode', 'dialogueBoost', 'loudness'] as const;
export type AudioShapingKey = typeof AUDIO_SHAPING_KEYS[number];
export type AudioShapingRoutes = Record<AudioShapingKey, 'client' | 'server' | 'unavailable'>;

export function audioShapingDefaults(value?: AudioShaping): AudioShaping {
  return {
    nightMode: value?.nightMode === true,
    dialogueBoost: value?.dialogueBoost === 'low' || value?.dialogueBoost === 'high' ? value.dialogueBoost : 'off',
    loudness: value?.loudness === true,
  };
}

export function audioShapingRoutes(client: AudioShapingCapabilities | undefined, server: boolean, routeAvailable = true): AudioShapingRoutes {
  const path = (key: AudioShapingKey) => routeAvailable && client?.[key] ? 'client' : server ? 'server' : 'unavailable';
  return { nightMode: path('nightMode'), dialogueBoost: path('dialogueBoost'), loudness: path('loudness') };
}

export function shapingFor(values: AudioShaping, routes: AudioShapingRoutes, path: 'client' | 'server'): Partial<AudioShaping> {
  return {
    ...(routes.nightMode === path ? { nightMode: values.nightMode } : {}),
    ...(routes.dialogueBoost === path ? { dialogueBoost: values.dialogueBoost } : {}),
    ...(routes.loudness === path ? { loudness: values.loudness } : {}),
  };
}

export function shapingActive(shaping: Partial<AudioShaping>): boolean {
  return shaping.nightMode === true || shaping.dialogueBoost === 'low' || shaping.dialogueBoost === 'high' || shaping.loudness === true;
}

export function audioShapingDSP(values: Partial<AudioShaping>, measurement?: Loudness | number) {
  if (!shapingActive(values)) return undefined;
  const measuredLUFS = typeof measurement === 'number' ? measurement : measurement?.lufs;

  const level: { loudnessTargetLUFS?: number; loudnessGainDB?: number; loudnessMeter?: typeof LOUDNESS_METER } = {};
  if (values.loudness) {
    level.loudnessTargetLUFS = PROGRAMME_LOUDNESS.targetLUFS;
    if (typeof measuredLUFS === 'number' && Number.isFinite(measuredLUFS)) level.loudnessGainDB = loudnessLiftDB(measuredLUFS);
    else level.loudnessMeter = LOUDNESS_METER;
  }
  return {
    dialogueGainDB: values.dialogueBoost === 'high' ? 8 : values.dialogueBoost === 'low' ? 4 : 0,
    ...(values.nightMode ? { compressor: {
      thresholdDB: -30, ratio: 4, makeupGainDB: 10, attackMilliseconds: 5, releaseMilliseconds: 250, kneeDB: 6,
    } } : {}),
    ...level,
    limiterDB: -1,
  };
}
