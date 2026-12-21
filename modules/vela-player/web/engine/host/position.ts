import type { HostContext } from './state';
/** The plan-axis time represented by native media time zero. For live HLS,
 * choose the clock at attachment and keep it as the seekable window moves.
 */
export function nativeOriginSeconds(input: {
  timelineOriginSeconds?: number;
  live: boolean;
  liveWindowStart?: number;
  seekableStart?: number;
  legacyOffset: boolean;
  position: number;
}): number {
  if (!input.live) return input.timelineOriginSeconds ?? (input.legacyOffset ? input.position : 0);

  const origin = input.timelineOriginSeconds ?? 0;
  const { liveWindowStart, seekableStart } = input;
  if (liveWindowStart === undefined || seekableStart === undefined) return origin;

  // The element can expose the source timestamps or begin at zero. A playlist
  // can advance between the plan and metadata, so compare proximity to the two
  // expected starts instead of requiring an exact match.
  return Math.abs(seekableStart + origin - liveWindowStart) <= Math.abs(seekableStart)
    ? origin
    : liveWindowStart;
}

export function nativeSeekTime(seconds: number, origin: number): number {
  return Math.max(0, seconds - origin);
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
