import { SeekLanding } from '../seek-landing';
import { readPosition } from './position';
import { resetProgress } from './watchdog';
import type { HostContext } from './state';

/** Shared by native media elements and the managed MSE pipeline. */
export function settleMediaSeek(context: HostContext, interrupted = false, now = performance.now()) {
  const seek = context.session.pendingSeek;
  if (!seek?.authorized || context.media.runtime || context.media.backend === 'webgpu') return false;
  const video = context.surface.video;
  const pipeline = context.media.pipeline;
  const { status, wantsPlay } = context.playback;
  const ready = !interrupted && !video.seeking && !video.error && Number.isFinite(video.currentTime) &&
    (pipeline ? pipeline.initialPositionPlaced && seek.placed !== false : true) &&
    (wantsPlay ? status === 'playing' && !video.paused && video.readyState >= 3
      : status === 'paused' && video.paused && video.readyState >= 2);
  const position = readPosition(context);
  const landing = seek.landing ??= new SeekLanding();
  if (!landing.sample(position, seek.position, ready, now)) return false;

  context.session.pendingSeek = undefined;
  if (Math.abs(position - seek.position) >= 1) {
    resetProgress(context, position);
    context.session.clampedSeekId = seek.commandId;
    const overlay = context.tracks.overlay;
    if (overlay) void overlay.seek(position, ++context.tracks.overlayEpoch).catch(() => {});
  }
  return true;
}
