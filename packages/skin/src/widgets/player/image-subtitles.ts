import { useEffect, useMemo, useState } from 'react';
import { ImageSubtitleFallback, ImageSubtitleSource, PgsSubtitlePlayback, randomId, VobSubSubtitlePlayback } from '@vela/core';
import type { ImageSubtitleFormat, PlaybackPlan, SessionCommand } from '@vela/protocol/types';
import type { Snapshot, VelaPlayerProps } from '@vela/player-api';
import { belongs } from './bar-facts';

type FetchMedia = ConstructorParameters<typeof ImageSubtitleSource>[2];
type Window = NonNullable<VelaPlayerProps['pgsWindow' | 'vobSubWindow']>;

export function useImageSubtitles(plan: PlaybackPlan | null, fetchMedia: FetchMedia | undefined,
  formats: readonly ImageSubtitleFormat[] | undefined, fallback: (command: SessionCommand, snapshot: Snapshot) => void) {
  const [result, setResult] = useState<{ url: string; window: Window }>();
  const [selection, setSelection] = useState<{ sessionId: string; sourceGeneration: number; trackId: string | null }>();
  const window = result?.window;
  const attempted = useMemo(() => new ImageSubtitleFallback(), [plan?.sessionId]);
  const selected = selection && selection.sessionId === plan?.sessionId && selection.sourceGeneration === plan?.sourceGeneration
    ? selection.trackId : plan?.selectedSubtitleTrackId;
  const track = plan?.subtitleTracks.find(track => track.id === selected);
  const delivery = track?.delivery;
  const image = delivery?.kind === 'external' &&
    (delivery.format === 'pgs' || delivery.format === 'vobsub' || delivery.format === 'dvdsub') ? delivery : undefined;
  const url = image?.url;
  const sessionId = plan?.sessionId;
  const sourceGeneration = plan?.sourceGeneration;
  const trackId = track?.id;
  const format = image?.format;
  const supported = format && formats?.includes(format === 'dvdsub' ? 'vobsub' : format);
  const cursor = useMemo(() => {
    if (!fetchMedia || !trackId || !url || !supported) return;
    const source = new ImageSubtitleSource(url, trackId, fetchMedia);
    return format === 'pgs' ? new PgsSubtitlePlayback(source) : new VobSubSubtitlePlayback(source);
  }, [fetchMedia, sessionId, sourceGeneration, trackId, url, format, supported]);
  useEffect(() => () => cursor?.stop(), [cursor]);

  const active = url && url === result?.url && window?.sessionId === sessionId && window?.sourceGeneration === sourceGeneration &&
    window?.trackId === trackId ? window : undefined;
  return {
    pgsWindow: active && 'displays' in active ? active : undefined,
    vobSubWindow: active && 'documents' in active ? active : undefined,
    update(snapshot: Snapshot) {
      if (!plan || sessionId === undefined || sourceGeneration === undefined || !belongs(snapshot, plan)) return;
      const activeTrack = snapshot.pendingSubtitleTrackId ?? snapshot.subtitleTrackId;
      if (activeTrack !== undefined && activeTrack !== selected) {
        setSelection({ sessionId, sourceGeneration, trackId: activeTrack });
      }
      if (!url || !trackId) return;
      const burn = () => fallback({ kind: 'tracks', subtitleTrackId: trackId, burnImageSubtitles: true,
        idempotencyKey: randomId(), sourceGeneration: snapshot.sourceGeneration, seekGeneration: snapshot.seekGeneration }, snapshot);
      // Legacy brokers can offer a window to an embedded-only host. Its original file
      // still carries the stream. An HLS path needs server rendering.
      if (supported === false && activeTrack === trackId && snapshot.seekTarget == null) {
        const path = plan.paths.find(path => path.id === plan.selectedPathId);
        if (path?.transport === 'hls' && attempted.takeUnsupported(trackId, image?.canBurnIn === true)) burn();
      }
      if (!cursor) return;
      if (activeTrack !== trackId) {
        cursor.stop();
        return;
      }
      const titleMs = ((snapshot.seekTarget ?? snapshot.position) - (snapshot.subtitleStyle?.offsetSeconds ?? 0)) * 1000;
      void cursor.update(titleMs, snapshot.seekGeneration, window => setResult({
        url, window: { ...window, sessionId, sourceGeneration, trackId },
      }), error => {
        if (attempted.take(trackId, image?.canBurnIn === true, error)) burn();
      }, snapshot.seekTarget == null);
    },
  };
}
