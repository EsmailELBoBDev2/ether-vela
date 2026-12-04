import type { PlaybackSound } from '@vela/player-api';

export function vegaSound(sound: PlaybackSound | undefined, silent: boolean): Required<PlaybackSound> {
  return silent ? { muted: true, volume: 0 } : { muted: sound?.muted ?? false, volume: sound?.volume ?? 1 };
}
