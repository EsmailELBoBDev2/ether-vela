import type { SecretStore } from '@vela/core';
import { DEFAULT_TV_INTERFACE_SIZE, TV_INTERFACE_SCALES, type TvInterfaceSize } from '@vela/skin/src/tv-pixel-scale';

const KEY = 'tv-interface-size';

export function isTvInterfaceSize(value: unknown): value is TvInterfaceSize {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TV_INTERFACE_SCALES, value);
}

export function readInterfaceSize(storage: SecretStore, tv: boolean): TvInterfaceSize | undefined {
  if (!tv) return undefined;
  try {
    const saved = storage.get(KEY);
    if (isTvInterfaceSize(saved)) return saved;
  } catch { /* Use the TV default if storage is unavailable. */ }
  return DEFAULT_TV_INTERFACE_SIZE;
}

export function saveInterfaceSize(storage: SecretStore, size: TvInterfaceSize): void {
  storage.set(KEY, size);
}
