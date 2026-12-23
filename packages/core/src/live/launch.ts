import type { SecretStore } from '../session';
import { readLineup, type GuideApi } from './guide';

export interface LaunchSettings {
  destination: 'home' | 'live';
  resumeLastChannel: boolean;
}

const KEY = 'launch-settings';
const defaults: LaunchSettings = { destination: 'home', resumeLastChannel: false };

export function readLaunchSettings(storage: SecretStore): LaunchSettings {
  try {
    const saved = JSON.parse(storage.get(KEY) ?? 'null');
    return {
      destination: saved?.destination === 'live' ? 'live' : 'home',
      resumeLastChannel: saved?.resumeLastChannel === true,
    };
  } catch {
    return defaults;
  }
}

export function saveLaunchSettings(storage: SecretStore, settings: LaunchSettings): void {
  storage.set(KEY, JSON.stringify(settings));
}

/** What choosing Live TV inside the app opens. Saved on this device, independent of the startup choice. */
export type LiveTvEntry = 'guide' | 'last-channel';

const ENTRY_KEY = 'live-tv-entry';

export function readLiveTvEntry(storage: SecretStore): LiveTvEntry {
  try {
    return storage.get(ENTRY_KEY) === 'last-channel' ? 'last-channel' : 'guide';
  } catch {
    return 'guide';
  }
}

export function saveLiveTvEntry(storage: SecretStore, entry: LiveTvEntry): void {
  storage.set(ENTRY_KEY, entry);
}

export type LaunchDestination = { kind: 'home' | 'guide' } | { kind: 'channel'; id: string };

/** A Live TV source is present only after the selected viewer's capability check. */
export async function launchDestination(
  settings: LaunchSettings,
  source: Pick<GuideApi, 'channels' | 'guideLineup'> | null,
  rememberedChannel: () => string | null,
): Promise<LaunchDestination> {
  if (settings.destination === 'home' || !source) return { kind: 'home' };
  if (settings.resumeLastChannel) {
    try {
      const id = rememberedChannel();
      if (id && (await readLineup(source)).some(channel => channel.id === id)) return { kind: 'channel', id };
    } catch { /* The guide owns retries if the lineup could not be read. */ }
  }
  return { kind: 'guide' };
}

/** How long choosing Live TV may wait for the lineup before the guide opens instead. */
export const LIVE_TV_ENTRY_TIMEOUT_MS = 1500;

/**
 * Where an in-app Live TV entry goes for the saved entry choice: the remembered channel full
 * screen when it is still in the lineup (the same check as `launchDestination`), else the guide.
 * The decision never waits longer than `timeoutMs`; a lineup that cannot be read opens the guide.
 */
export async function liveTvDestination(
  entry: LiveTvEntry,
  source: Pick<GuideApi, 'channels' | 'guideLineup'> | null,
  rememberedChannel: () => string | null,
  timeoutMs = LIVE_TV_ENTRY_TIMEOUT_MS,
): Promise<LaunchDestination> {
  if (entry !== 'last-channel' || !source) return { kind: 'guide' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      launchDestination({ destination: 'live', resumeLastChannel: true }, source, rememberedChannel),
      new Promise<LaunchDestination>(resolve => { timer = setTimeout(() => resolve({ kind: 'guide' }), Math.max(0, timeoutMs)); }),
    ]);
  } catch {
    return { kind: 'guide' };
  } finally {
    clearTimeout(timer);
  }
}
