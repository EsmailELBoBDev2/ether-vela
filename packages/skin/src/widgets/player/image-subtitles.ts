import { useEffect, useMemo, useState } from 'react';
import { ImageSubtitleFallback, ImageSubtitleSource, PgsSubtitlePlayback, randomId } from '@vela/core';
import type { PlaybackPlan, SessionCommand } from '@vela/protocol/types';
import type { Snapshot, VelaPlayerProps } from '@vela/player-api';
import { belongs } from './bar-facts';

type FetchMedia = ConstructorParameters<typeof ImageSubtitleSource>[2];
type Window = NonNullable<VelaPlayerProps['pgsWindow']>;

export function useImageSubtitles(plan: PlaybackPlan | null, fetchMedia: FetchMedia | undefined,
  fallback: (command: SessionCommand, snapshot: Snapshot) => void) {
  const [result, setResult] = useState<{ url: string; window: Window }>();
  const window = result?.window;
  const attempted = useMemo(() => new ImageSubtitleFallback(), [plan?.sessionId]);
  const track = plan?.subtitleTracks.find(track => track.id === plan.selectedSubtitleTrackId);
  const delivery = track?.delivery;
  const url = delivery?.kind === 'external' && delivery.format === 'pgs' ? delivery.url : undefined;
  const canBurnIn = delivery?.kind === 'external' && delivery.format === 'pgs' && delivery.canBurnIn === true;
  const sessionId = plan?.sessionId;
  const sourceGeneration = plan?.sourceGeneration;
  const trackId = track?.id;
  const cursor = useMemo(() => fetchMedia && trackId && url
    ? new PgsSubtitlePlayback(new ImageSubtitleSource(url, trackId, fetchMedia)) : undefined,
    [fetchMedia, sessionId, sourceGeneration, trackId, url]);
  useEffect(() => () => cursor?.stop(), [cursor]);

  return {
    window: url && url === result?.url && window?.sessionId === sessionId && window?.sourceGeneration === sourceGeneration &&
      window?.trackId === trackId ? window : undefined,
    update(snapshot: Snapshot) {
      if (!url || !cursor || !plan || !trackId || sessionId === undefined || sourceGeneration === undefined || !belongs(snapshot, plan)) return;
      if (snapshot.subtitleTrackId !== trackId) {
        cursor.stop();
        return;
      }
      const titleMs = ((snapshot.seekTarget ?? snapshot.position) - (snapshot.subtitleStyle?.offsetSeconds ?? 0)) * 1000;
      void cursor.update(titleMs, snapshot.seekGeneration, window => setResult({
        url, window: { ...window, sessionId, sourceGeneration, trackId },
      }), error => {
        if (attempted.take(trackId, canBurnIn, error)) {
          fallback({ kind: 'tracks', subtitleTrackId: trackId, burnImageSubtitles: true,
            idempotencyKey: randomId(), sourceGeneration: snapshot.sourceGeneration, seekGeneration: snapshot.seekGeneration }, snapshot);
        }
      });
    },
  };
}
