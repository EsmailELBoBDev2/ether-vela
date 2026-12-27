import type { DiagnosticPlayback } from '@vela/protocol/types';
import { ReadRetryBudget, mediaHttpError, transientMediaHttpStatus, transientReadFailure } from '../read-retry';
import { playbackMark } from '../timing';
import { decoderRetry } from '../universal/retry';
import { timeRanges } from '../gap-jump';
import type { Failure, RecoveryRefusal, Rendition } from '../model';
import { delay, type Generation } from '../session';
import { PlaybackFault } from '../pipeline';
import type { HostContext } from './state';
import { readPosition, readDuration, readFrameMetrics } from './position';
import { detachMedia } from './native-events';
import { resetMedia, activateSource, releaseOriginal } from './media';
import { emitHostEvent, publishHostState } from './events';
import { hlsBackend } from '../hls-route';
import { hlsRouteFacts, routeKey, candidateSources, supportsSource } from './quality';
import { requestFallback, requestSwitch } from './authorizations';
export function failPlayback(context: HostContext, failure: Failure) {
  const position = readPosition(context);
  const duration = readDuration(context);
  const metrics = readFrameMetrics(context);
  context.session.pendingSeek = undefined;
  context.session.pendingSwitch = undefined;
  context.playback.failure = failure;
  context.playback.status = 'failed';
  context.session.controller.cancel();
  detachMedia(context);
  resetMedia(context);
  context.playback.terminalMedia = { position, duration, ...metrics };
  emitHostEvent(context, { type: 'error', failure });
  context.telemetry.lastObservation = -Infinity;
  publishHostState(context);
}
export const readRetries = new WeakMap<HostContext, ReadRetryBudget>();
function rung(r?: Rendition) {
  return r ? { id: r.id, height: r.height ?? null, bandwidth: r.bandwidth, copyRung: r.copyRung ?? null } : null;
}

// A media error may need an asynchronous HTTP probe. Copy values before
// the browser resets the element or a replacement source disposes the pipeline.
export function adaptiveVodSnapshot(context: HostContext) {
  const { pipeline, source } = context.media;
  if (!pipeline?.adaptiveVod && (!source?.adaptive || context.session.current?.live)) return;
  const video = context.surface.video;
  const ranges = timeRanges(video.buffered);
  const index = ranges.findIndex(range => range.end >= video.currentTime);
  const around = index < 0 ? ranges.length : index;
  return {
    current: rung(pipeline?.current),
    lastAbrChoice: rung(pipeline?.lastAbrChoice),
    lastAppended: pipeline?.lastAppended ? { ...pipeline.lastAppended } : null,
    readyState: video.readyState,
    videoWidth: video.videoWidth,
    videoHeight: video.videoHeight,
    currentTime: video.currentTime,
    buffered: ranges.slice(Math.max(0, around - 1), around + 2),
  };
}

function diagnosticRenditions(snapshot: ReturnType<typeof adaptiveVodSnapshot>) {
  if (!snapshot) return {};
  const { readyState, ...renditions } = snapshot;
  return { readyState, renditions };
}

export async function recoverPlayback(context: HostContext, error: unknown, token: Generation,
  snapshot = adaptiveVodSnapshot(context)) {
  if (!context.session.controller.current(token) || context.recovery.active || context.session.pendingSwitch?.recovery) return;
  context.recovery.active = true;
  const http = mediaHttpError(error);
  const kind =
    error instanceof PlaybackFault
      ? error.kind
      : http || error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')
        ? 'network'
        : 'source';
  const position = readPosition(context);
  const failure: Failure = {
    kind,
    message: error instanceof Error ? error.message : String(error),
    recoverable: true,
  };
  const readout = context.media.runtime?.readout;
  context.recovery.history.record({
    atMilliseconds: performance.now(),
    sourceGeneration: context.session.controller.source,
    seekGeneration: context.session.controller.seek,
    positionSeconds: position,
    delivery: context.media.source?.delivery ?? null,
    backend: context.media.backend,
    kind,
    message: failure.message,
    bufferAheadSeconds: readout?.bufferAheadSeconds ?? null,
    readAheadSeconds: readout?.readAheadSeconds ?? null,
  });
  if (typeof window !== 'undefined') {
    const detail: Omit<DiagnosticPlayback, 'at'> = {
      sessionId: token.sessionId,
      delivery: context.media.source?.delivery,
      phase: 'recovering',
      error: { class: kind, message: http ? `Media request returned HTTP ${http.httpStatus}` : `Media recovery (${kind})` },
      ...diagnosticRenditions(snapshot),
    };
    window.dispatchEvent(new CustomEvent('vela:playback-recovery', { detail }));
  }
  // A replacement session clears the history before a lab can inspect it.
  if (snapshot) {
    const diagnostic = context.recovery.history.snapshot().at(-1);
    // Browser console previews truncate objects after a handful of properties.
    console.warn('adaptive VOD recovery', JSON.stringify({ ...diagnostic, ...snapshot }));
  }
  if (context.watchdog.startTimer) clearTimeout(context.watchdog.startTimer);
  context.watchdog.startTimer = undefined;
  playbackMark('source:failed');
  context.playback.status = 'recovering';
  context.playback.failure = null;
  publishHostState(context, true);
  const local = context.session.current?.id.startsWith('local-');
  const readFailure = !local && (http ? transientMediaHttpStatus(http.httpStatus) : transientReadFailure(failure.message, kind));
  try {
    if (context.media.source && readFailure) {
      let budget = readRetries.get(context);
      const key = `${token.sessionId}:${context.media.source.id}`;
      if (!budget || budget.key !== key) {
        budget = new ReadRetryBudget(key, context.session.current?.live);
        readRetries.set(context, budget);
      }
      const wait = budget.next(performance.now(), http?.retryAfterMs);
      if (wait !== null) {
        const source = context.media.source;
        detachMedia(context);
        resetMedia(context);
        await delay(wait, token.signal);
        if (!context.session.controller.current(token)) return;
        context.recovery.active = false;
        await activateSource(context, source, position, true, true);
        return;
      }
      failPlayback(context, {
        kind: 'network',
        message: 'The stream is temporarily unavailable. Please try again.',
        recoverable: false,
      });
      return;
    }
    const retry =
      !readFailure && context.media.backend === 'webgpu' &&
      (!failure.message.startsWith('Original first-frame deadline') ||
        context.media.runtime?.readout.decoderReady)
        ? decoderRetry(failure.message)
        : null;
    if (retry && context.media.source && !context.recovery.localDecoderRetries.has(context.media.source.id)) {
      context.recovery.localDecoderRetries.add(context.media.source.id);
      context.recovery.active = false;
      // Local decoder replacement retains the broker's source/seek identity.
      await activateSource(context, context.media.source, position, true, true, retry);
      return;
    }
    if (
      !readFailure && context.media.backend === 'webgpu' &&
      context.media.source &&
      (context.media.source.delivery === 'hls' ||
        (local && !!context.surface.video.canPlayType(context.media.source.mime))) &&
      !context.recovery.browserFallbacks.has(routeKey(context, context.media.source))
    ) {
      context.recovery.browserFallbacks.add(routeKey(context, context.media.source));
      if (context.recovery.browserFallbacks.size > 32)
        context.recovery.browserFallbacks.delete(context.recovery.browserFallbacks.values().next().value!);
      context.recovery.active = false;
      await activateSource(context, context.media.source, position, true, true);
      return;
    }
    // The segment pipeline could not start this stream (a playlist or codec it does not take):
    // try any remaining HLS backend before the next source.
    if (
      !readFailure &&
      context.media.backend === 'mse' &&
      !context.watchdog.everPlayed &&
      context.media.source?.delivery === 'hls' &&
      !context.recovery.segmentFallbacks.has(routeKey(context, context.media.source)) &&
      hlsBackend({ ...hlsRouteFacts(context, context.media.source), segmentsFailed: true })
    ) {
      context.recovery.segmentFallbacks.add(routeKey(context, context.media.source));
      if (context.recovery.segmentFallbacks.size > 32)
        context.recovery.segmentFallbacks.delete(context.recovery.segmentFallbacks.values().next().value!);
      context.recovery.active = false;
      await activateSource(context, context.media.source, position, true, true);
      return;
    }
    context.playback.resumePosition = position;
    releaseOriginal(context);
    // Requests already retry twice; source handoff is bounded by plan length.
    await delay(300, token.signal);
    // A delayed recovery must not fail media that has since genuinely resumed.
    if (
      !context.surface.video.error &&
      context.surface.video.readyState >= 3 &&
      (!context.surface.video.paused || !context.playback.wantsPlay)
    ) {
      context.playback.status = context.surface.video.paused ? 'paused' : 'playing';
      context.playback.failure = null;
      context.telemetry.lastObservation = -Infinity;
      publishHostState(context);
      return;
    }
    const session = context.session.current;
    const currentSource = context.media.source;
    if (session?.serverControlled) {
      const startup = !context.watchdog.everPlayed && currentSource?.strategy === 'direct' &&
        currentSource.id === session.selectedSourceId;
      if (!requestRecovery(context, position, [], startup)) failPlayback(context, failure);
      return;
    }
    const source = compatibleRecoverySources(context).find(s => !context.recovery.attempted.has(s.id));
    if (!source) {
      failPlayback(context, failure);
      return;
    }
    // Release the guard before activation so a failed replacement can advance again.
    context.recovery.active = false;
    await activateSource(context, source, position, true);
  } catch (e) {
    if (context.session.controller.current(token))
      failPlayback(context, { kind, message: String(e), recoverable: false });
  } finally {
    context.recovery.active = false;
  }
}

function compatibleRecoverySources(context: HostContext) {
  return candidateSources(context).filter(s => s.recoveryAllowed !== false &&
    s.timeline === context.media.source?.timeline && s.edition === context.media.source?.edition &&
    (!context.tracks.audio || s.audioTrackId === context.tracks.audio));
}

function requestRecovery(context: HostContext, position: number, smaller: string[], startup: boolean, prepared = false) {
  const session = context.session.current!;
  const preparedPath = prepared && session.sources.find(source => source.id === session.fallback?.pathId && supportsSource(context, source));
  const candidates = [
    ...(preparedPath ? [{ id: preparedPath.id, onDemand: true as const }] : []),
    ...(startup ? (session.startupFallbackSources ?? []).filter(path =>
      session.sources.some(source => source.id === path.id && supportsSource(context, source)) ||
      session.onDemandSources?.some(source => source.id === path.id)) : []),
    ...compatibleRecoverySources(context).filter(s => s.boundaries?.some(at => at <= position)),
    ...(session.onDemandSources ?? []),
  ].filter(source => source.id !== session.selectedSourceId && !context.recovery.attempted.has(source.id));
  const source = smaller.map(id => candidates.find(candidate => candidate.id === id)).find(Boolean) ?? candidates[0];
  if (source) requestSwitch(context, source, position, true);
  else if (!context.recovery.prepared && session.fallback?.state === 'idle') requestFallback(context, position);
  else return false;
  return true;
}

export function failRecovery(context: HostContext) {
  failPlayback(context, { kind: 'unsupported', message: 'The player could not switch to a compatible playback source.', recoverable: false });
}

export function refuseRecovery(context: HostContext, result: RecoveryRefusal) {
  const pending = context.session.pendingSwitch;
  if (!pending?.recovery || result.idempotencyKey !== pending.idempotencyKey || result.sessionId !== pending.sessionId ||
      result.sourceGeneration !== pending.source || result.seekGeneration !== pending.seek ||
      result.sessionId !== context.session.current?.id || result.sourceGeneration !== context.session.controller.source ||
      result.seekGeneration !== context.session.controller.seek || context.playback.status !== 'recovering') return;
  context.session.pendingSwitch = undefined;
  if (pending.preparing || !requestRecovery(context, pending.position, result.smallerPathIds, !context.watchdog.everPlayed))
    failRecovery(context);
}

export function advancePreparedRecovery(context: HostContext) {
  const pending = context.session.pendingSwitch;
  if (!pending?.preparing) return;
  const state = context.session.current?.fallback?.state;
  if (state === 'idle' || state === 'preparing') return;
  context.session.pendingSwitch = undefined;
  if (state !== 'ready' || !requestRecovery(context, pending.position, [], !context.watchdog.everPlayed, true))
    failRecovery(context);
}
