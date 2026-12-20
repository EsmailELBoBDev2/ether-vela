import type { HostContext } from './state';
/**
 * The plan-axis time the native element's time zero represents. For an on-demand
 * HLS stream that is the path's timelineOriginSeconds (the position the stream was
 * started at). For live it is the plan's window start: Ether's live origin is the
 * broadcast encoder's base (0, frontends/vela output.go TimelineOrigin), which is
 * the zero of the media-timestamp axis, not of the playlist — a live playlist's
 * first segment sits at windowStartSeconds on that axis (frontend.LiveAnchor),
 * and the native element's timeline starts at that first segment. Mapping a
 * broadcast-clock position through the encoder origin instead lands it a whole
 * window start outside the element's seekable range on a full, sliding window.
 */
export function nativeOriginSeconds(input: {
  timelineOriginSeconds?: number;
  live: boolean;
  liveWindowStart?: number;
  legacyOffset: boolean;
  position: number;
}): number {
  if (input.live) return input.liveWindowStart ?? input.timelineOriginSeconds ?? 0;
  return input.timelineOriginSeconds ?? (input.legacyOffset ? input.position : 0);
}
export function readPosition(context: HostContext) {
  return (
    context.playback.terminalMedia?.position ??
    context.media.runtime?.position ??
    (context.surface.video.readyState >= 1 && Number.isFinite(context.surface.video.currentTime)
      ? context.media.nativeOrigin + context.surface.video.currentTime
      : context.playback.resumePosition)
  );
}
export function readSubtitlePosition(context: HostContext) {
  const seek = context.session.pendingSeek;
  return seek?.authorized ? seek.position : readPosition(context);
}

export function readDuration(context: HostContext) {
  if (context.session.current?.live) return null;
  return (
    context.playback.terminalMedia?.duration ??
    context.media.runtime?.readout.duration ??
    (Number.isFinite(context.surface.video.duration)
      ? context.media.nativeOrigin + context.surface.video.duration
      : (context.session.current?.duration ?? null))
  );
}
export function readFrameMetrics(context: HostContext) {
  const quality = context.surface.video.getVideoPlaybackQuality?.();
  return {
    frames: context.media.runtime?.readout.frames ?? quality?.totalVideoFrames ?? null,
    dropped: context.media.runtime?.readout.dropped ?? quality?.droppedVideoFrames ?? null,
  };
}
export function snapshotBitrate(context: HostContext) {
  const rendition = context.media.source?.renditions?.find(
    (r) =>
      r.id ===
      (context.quality.manual ?? context.quality.automatic.id ?? context.media.source?.initialRenditionId),
  );
  return (
    context.media.pipeline?.current?.bandwidth ??
    rendition?.bandwidth ??
    context.media.source?.quality?.bitrate ??
    null
  );
}
