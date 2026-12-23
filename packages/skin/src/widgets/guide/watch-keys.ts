// Live watch's keys, pure: up and down (and the remote's channel keys) flick a
// channel, Enter tunes the dialled one at once and Escape forgets it.
import type { LiveController } from './controller';

const ZAP_KEYS: Record<string, -1 | 1> = {
  ArrowUp: -1,
  PageUp: -1,
  ChannelUp: -1,
  ArrowDown: 1,
  PageDown: 1,
  ChannelDown: 1,
};

/** Returns whether the key was taken. */
export function liveWatchKey(controller: LiveController, key: string, playingId: string, dialling: boolean): boolean {
  const step = ZAP_KEYS[key];
  if (step !== undefined) {
    controller.zapWatch(step, playingId);
    return true;
  }
  if (dialling && key === 'Enter') {
    controller.commitWatchZap();
    return true;
  }
  if (dialling && key === 'Escape') {
    controller.cancelWatchZap();
    return true;
  }
  return false;
}
