import { ElementAudioShaping } from '../audio-shaping';
import { releaseSeekPicture } from './seek-picture';
import { playbackMark } from '../timing';
import type { EngineEvent } from '../model';
import type { HostContext } from './state';
import { snapshotHost } from './telemetry';
export function emitHostEvent(context: HostContext, event: EngineEvent) {
  context.events.deliver(
    event.type === 'error'
      ? {
          ...event,
          sessionId: context.session.current?.id ?? null,
          sourceGeneration: context.session.controller.source,
          seekGeneration: context.session.controller.seek,
        }
      : event,
  );
}
export function publishHostState(context: HostContext, force = false) {
  if (context.lifecycle.disposed) return;
  if (context.media.pipeline?.audioTrackId) context.tracks.audio = context.media.pipeline.audioTrackId;
  if (
    context.media.runtime &&
    !context.watchdog.frameSeen &&
    context.media.runtime.readout.presentedFrames > 0
  ) {
    context.watchdog.frameSeen = true;
    force = true;
    releaseSeekPicture(context);
    playbackMark('first-frame', 'webgpu');
  }
  const now = performance.now();
  if (!force && now - context.telemetry.lastObservation < 250) return;
  if (!context.media.runtime && context.media.source && context.media.backend !== 'webgpu') {
    const { surface } = context;
    if (surface.audioShaping) {
      surface.shapingGraph ??= new ElementAudioShaping(surface.video, () => publishHostState(context, true));
    }
    const selected = context.tracks.audio ?? context.session.current?.audioTrackId;
    const count = context.session.current?.audioTracks.find(track => track.id === selected)?.channels;
    const channels = count && count > 0 && count <= 8 ? count : 2;
    surface.shapingGraph?.set(surface.audioShaping, channels);
  }
  context.telemetry.lastObservation = now;
  emitHostEvent(context, { type: 'snapshot', snapshot: snapshotHost(context) });
}
