import type { PlaybackTarget } from '@vela/core';

export function matchesWatch(target: PlaybackTarget, current: PlaybackTarget | null): boolean {
  return current?.kind === target.kind && current.id === target.id;
}

export function watchNeedsRestart(wasFocused: boolean, focused: boolean, target: PlaybackTarget, current: PlaybackTarget | null): boolean {
  return focused && !wasFocused && !matchesWatch(target, current);
}
