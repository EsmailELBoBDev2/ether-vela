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
