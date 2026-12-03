import type { ServerCapabilities } from '../wire';

export interface OwnerFeatures {
  favoritesAllowed: boolean;
  calendarAvailable: boolean;
  /** Undefined preserves the entry point’s legacy behavior on older servers. */
  playlistsAvailable: boolean | undefined;
}

export function ownerFeatures(features?: Partial<ServerCapabilities['features']>): OwnerFeatures {
  return {
    calendarAvailable: features?.calendar?.available === true,
    favoritesAllowed: features?.favorites?.available !== false,
    playlistsAvailable: features?.playlists?.available,
  };
}
