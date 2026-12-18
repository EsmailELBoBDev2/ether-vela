import { nativeFileSupported, packetFileSupported } from '../path-playability';
import { codecKnown } from '../model';
import type { Source } from '../model';
import { mediaSourceClass } from '../pipeline';
import { hlsBackend, type HlsBackend, type HlsRouteFacts } from '../hls-route';
import type { HostContext } from './state';
import { activateSource } from './media';
import { readPosition } from './position';
export function adaptCoreQuality(context: HostContext) {
  if (
    !context.media.runtime ||
    context.media.source?.delivery !== 'hls' ||
    context.session.pendingSwitch ||
    context.session.pendingSeek ||
    context.tracks.pendingTracks ||
    context.recovery.active ||
    !context.playback.wantsPlay
  )
    return;
  const next = context.quality.automatic.sample(
    context.media.source.renditions ?? [],
    context.playback.status === 'buffering',
    context.media.runtime.readout.throughputBps ?? null,
  );
  if (next) {
    context.quality.manual = null;
    void activateSource(context, context.media.source, readPosition(context), false, true);
  }
}
export function routeKey(context: HostContext, source: Source) {
  return [
    String(context.session.current?.id),
    context.session.controller.source,
    context.session.controller.seek,
    source.id,
  ].join(':');
}
/** The facts hlsBackend decides an HLS source's player from, on this page, for this route. */
export function hlsRouteFacts(context: HostContext, source: Source): HlsRouteFacts {
  const MS = mediaSourceClass();
  const key = routeKey(context, source);
  return {
    adaptiveVod: source.adaptive && !context.session.current?.live,
    packetOffered: context.session.current?.live ? context.runtimes.live : context.runtimes.hls,
    packetCapable: !!context.runtimes.originalPlayback,
    packetFailed: context.recovery.browserFallbacks.has(key),
    segmentsFailed: context.recovery.segmentFallbacks.has(key),
    lowDelay: context.session.current?.lowDelay,
    mediaSource: !!MS,
    nativeHls: !!context.surface.video.canPlayType('application/vnd.apple.mpegurl'),
    apple: navigator.vendor === 'Apple Computer, Inc.',
    managedMediaSource: 'ManagedMediaSource' in globalThis,
    renditions: (source.renditions ?? []).map((r) => ({
      known: codecKnown(r),
      supported: !!MS && codecKnown(r) && MS.isTypeSupported(r.mime),
    })),
  };
}
export function backendFor(context: HostContext, source: Source): HlsBackend | null {
  if (source.delivery !== 'hls')
    return packetFileSupported(source, context.runtimes.originalPlayback) && !context.recovery.browserFallbacks.has(routeKey(context, source))
      ? 'packet'
      : null;
  return hlsBackend(hlsRouteFacts(context, source));
}
export function usesPacketRuntime(context: HostContext, source: Source) {
  return backendFor(context, source) === 'packet';
}
export function supportsSource(context: HostContext, source: Source) {
  if (source.edition !== context.session.current?.edition) return false;
  if (source.delivery === 'file')
    return packetFileSupported(source, context.runtimes.originalPlayback) ||
      nativeFileSupported(source.mime, context.surface.video.canPlayType(source.mime), context.session.current?.serverControlled === true);
  // Whether any player takes it, before a failure moved the route along.
  return hlsBackend({ ...hlsRouteFacts(context, source), packetFailed: false, segmentsFailed: false }) !== null;
}
export function candidateSources(context: HostContext) {
  const priority = { direct: 0, remux: 1, transcode: 2 };
  return (context.session.current?.sources ?? [])
    .filter((s) => supportsSource(context, s))
    .sort((a, b) => priority[a.strategy] - priority[b.strategy]);
}

/** A server-authorized startup handoff can open HLS at the requested position. */
export function startupFallbackSource(context: HostContext) {
  const session = context.session.current;
  return session?.startupFallbackSources?.find(path =>
    !context.recovery.attempted.has(path.id) &&
    (session.sources.some(source => source.id === path.id && supportsSource(context, source)) ||
      session.onDemandSources?.some(source => source.id === path.id)));
}
