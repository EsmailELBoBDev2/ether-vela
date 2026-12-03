import type { Command } from '@vela/player-api';

export interface AudioIntent {
  volume: number;
  muted: boolean;
}

/** The viewer's audio settings follow the surface across decoder replacements. */
export function playerAudio(
  current: AudioIntent,
  command: Extract<Command, { type: 'volume' | 'mute' }>,
): AudioIntent {
  if (command.type === 'mute') return { ...current, muted: command.muted ?? !current.muted };
  if (!Number.isFinite(command.value) || command.value < 0 || command.value > 1) {
    throw new Error('Volume outside 0–1');
  }
  return { volume: command.value, muted: command.value > 0 ? false : current.muted };
}
