import { SeekLanding } from '../seek-landing';
import { readPosition } from './position';
import { resetProgress } from './watchdog';
import type { HostContext } from './state';

/** Shared by native media elements and the managed MSE pipeline. */
export function settleMediaSeek(context: HostContext, options: {
  interrupted?: boolean;
  completion?: 'media' | 'play';
  now?: number;
} = {}) {
  const seek = context.session.pendingSeek;
  if (!seek?.authorized || context.media.runtime || context.media.backend === 'webgpu') return false;
  const video = context.surface.video;
  const pipeline = context.media.pipeline;
  const { wantsPlay } = context.playback;
  const position = readPosition(context);
  const distance = Math.abs(position - seek.position);
  const atTarget = !options.interrupted && !video.seeking && !video.error &&
    video.readyState >= 1 && Number.isFinite(video.currentTime) && distance < 1;
  const source = context.media.source;
  // Ordinary segmented seeks can be rebased. Preserve the host's existing
  // completion events, including play() resolving after a replacement opens.
  const immediate = atTarget || (!seek.published && (options.completion === 'play' ||
    (options.completion === 'media' && (source?.delivery !== 'file' || !source.original))));
  if (!immediate) {
    // Only published seeks and original files could stall before; a segmented or live
    // seek (whose clock can be rebased) still lands only on its completion events.
    if (!seek.published && (source?.delivery !== 'file' || !source.original)) return false;
    const ready = !options.interrupted && !video.seeking && !video.error && Number.isFinite(video.currentTime) &&
      (!pipeline || (pipeline.initialPositionPlaced && seek.placed !== false)) &&
      (wantsPlay ? !video.paused && video.readyState >= 3 : video.paused && video.readyState >= 2);
    const landing = seek.landing ??= new SeekLanding();
    if (!landing.sample(position, seek.position, ready, options.now)) return false;
  }

  context.session.pendingSeek = undefined;
  if (!immediate && distance >= 1) {
    if (['loading', 'buffering'].includes(context.playback.status))
      context.playback.status = wantsPlay ? 'playing' : 'paused';
    resetProgress(context, position);
    context.session.clampedSeekId = seek.commandId;
    const overlay = context.tracks.overlay;
    if (overlay) void overlay.seek(position, ++context.tracks.overlayEpoch).catch(() => {});
  }
  return true;
}
