import type { Command, PlaybackSound, VelaPlayerProps } from '@vela/player-api';
import { viewCommand } from './present';

/** Sound belongs to the watch, including while there is no player view to receive a command. */
export function playbackSound(
  current: PlaybackSound | undefined,
  command: Omit<Extract<Command, { type: 'mute' }>, 'id'> | Omit<Extract<Command, { type: 'volume' }>, 'id'>,
  muted: boolean,
): PlaybackSound | undefined {
  if (command.type === 'mute') return { ...current, muted: command.muted ?? !(current?.muted ?? muted) };
  if (!Number.isFinite(command.value) || command.value < 0 || command.value > 1) return current;
  return { ...current, volume: command.value };
}


// Keep sound present even while a watch is waiting for its next plan.
export function watchViewControls(
  sound: PlaybackSound | undefined,
  sent: { command: Command | undefined; on: string },
  sessionId: string,
): Pick<VelaPlayerProps, 'sound' | 'command'> {
  return { sound, command: viewCommand(sent.command, sent.on, sessionId) };
}
