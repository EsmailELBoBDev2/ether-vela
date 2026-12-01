import { KeplerVideoView, VideoPlayer } from '@amazon-devices/react-native-w3cmedia';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Failure, Snapshot, VelaPlayerViewProps } from '@vela/player-api';
import { defaultSubtitlePreferences } from '../../web/engine/universal/subtitles/types';
import { mediaURL } from './media-access';
import { playHls } from './hls';

export function VelaPlayerView(props: VelaPlayerViewProps) {
  const latest = useRef(props);
  latest.current = props;
  const plan = props.plan;
  const path = plan?.paths.find(path => path.id === plan.selectedPathId);
  const url = props.active !== false && !props.serverError ? path?.url : undefined;
  const [player, setPlayer] = useState<VideoPlayer | null>(null);
  const commandId = useRef(-1);

  useEffect(() => {
    if (!url || !plan || !path) return;
    const video = new VideoPlayer();
    const controller = new AbortController();
    let disposed = false;
    let state: Snapshot['state'] = 'loading';
    const emit = (next: Snapshot['state'], failure: Failure | null = null) => {
      if (disposed) return;
      state = next;
      latest.current.onSnapshot?.({
        sessionId: plan.sessionId, sourceGeneration: plan.sourceGeneration, seekGeneration: plan.seekGeneration,
        state, sourceId: path.id, strategy: path.kind, backend: path.transport === 'hls' ? 'mse' : 'file', renditionId: null, qualityIds: [],
        capabilities: { pip: false, fullscreen: false, audioSwitch: false }, lockedQuality: null,
        audioTracks: [], subtitleTracks: [], renditions: [], video: null, currentBitrateBps: null,
        requiredBandwidthBps: null, bufferAheadSeconds: null, throughputHistory: [], speed: 1, speeds: [1],
        pendingSubtitleTrackId: null, chapters: plan.chapters, subtitleError: null,
        subtitleStyle: defaultSubtitlePreferences, subtitleStyleAvailable: false, live: null,
        seekTarget: null, waiting: state === 'buffering' || state === 'loading', volume: 0, muted: true,
        preparation: state === 'loading' ? 'media-metadata' : null,
        position: Number.isFinite(video.currentTime) ? video.currentTime : plan.positionSeconds,
        duration: Number.isFinite(video.duration) ? video.duration : plan.durationSeconds ?? null,
        playable: [], throughputBps: null, droppedFrames: null, totalFrames: null, audioTrackIds: [],
        audioTrackId: null, pendingAudioTrackId: null, subtitleTrackId: null, failure,
      });
    };
    let step = 'authorizing media';
    const fail = () => {
      if (disposed) return;
      const failure: Failure = { kind: 'source', message: `Vega could not open this media while ${step}`, recoverable: false };
      emit('failed', failure);
      latest.current.onError?.(failure);
    };
    const listeners = {
      playing: () => emit('playing'), waiting: () => emit('buffering'), pause: () => emit('paused'),
      timeupdate: () => emit(state), ended: () => emit('ended'), error: fail,
    };
    let initialized = false;
    const start = async () => {
      const source = await mediaURL(url);
      if (disposed) return;
      step = 'initializing the player';
      await video.initialize();
      initialized = true;
      if (disposed) return;
      video.muted = true;
      video.volume = 0;
      for (const [event, listener] of Object.entries(listeners)) video.addEventListener(event, listener);
      if (plan.positionSeconds > 0) {
        video.addEventListener('loadedmetadata', () => { if (!disposed) video.currentTime = plan.positionSeconds; }, { once: true });
      }
      setPlayer(video);
      step = path.transport === 'hls' ? 'opening the HLS stream' : 'opening the media file';
      if (path.transport === 'hls') await playHls(video, url, path.mimeType, controller.signal);
      else {
        video.src = source;
        await video.play();
      }
    };
    const startup = start().catch(fail);
    return () => {
      disposed = true;
      controller.abort();
      setPlayer(null);
      if (initialized) video.pause();
      void startup.finally(() => {
        if (initialized) void video.deinitialize().catch(() => undefined);
      });
    };
  }, [url, plan?.sessionId, plan?.sourceGeneration]);

  useEffect(() => {
    const command = props.command;
    if (!player || !command || command.id <= commandId.current) return;
    commandId.current = command.id;
    async function run() {
      if (!player || !command) return;
      const result = (ok: boolean, failure?: Failure) => latest.current.onCommand?.({ id: command.id, ok, failure });
      try {
        switch (command.type) {
          case 'play': await player.play(); break;
          case 'pause': player.pause(); break;
          case 'seek': player.currentTime = command.seconds; break;
          case 'seekBy': player.currentTime = Math.max(0, player.currentTime + command.seconds); break;
          case 'mute': if (command.muted !== false) break;
          default: result(false, { kind: 'unsupported', message: 'Command unavailable in the muted Vega spike', recoverable: false }); return;
        }
        result(true);
      } catch {
        result(false, { kind: 'action', message: 'Vega media command failed', recoverable: false });
      }
    }
    void run();
  }, [player, props.command]);

  return <View style={props.style}>{player && (
    <KeplerVideoView videoPlayer={player} showControls={false} showCaptions={false}
      style={StyleSheet.absoluteFill} scalingmode={props.videoFill ? 'fill' : 'fit'} />
  )}</View>;
}
