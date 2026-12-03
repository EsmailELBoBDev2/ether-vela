import type { VideoPlayer } from '@amazon-devices/react-native-w3cmedia';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { CaptionInsets, PlaybackPlan } from '@vela/player-api';
import { parseTextSubtitles, SubtitleCueIndex, type SubtitleTextCue } from '../../web/engine/universal/subtitles/text';
import { mediaReference, mediaRequest } from './media-access';
import { titleTime } from './timeline';

export function VegaCaptions({ player, plan, origin, insets, onError }: {
  player: VideoPlayer;
  plan?: PlaybackPlan;
  origin: number;
  insets?: CaptionInsets;
  onError(message: string | null): void;
}) {
  const track = plan?.subtitleTracks.find(track => track.id === plan.selectedSubtitleTrackId);
  const delivery = track?.delivery;
  const url = delivery?.kind === 'external' ? delivery.url : track?.url;
  const format = delivery?.kind === 'external' ? delivery.format : 'webvtt';
  const [active, setActive] = useState<SubtitleTextCue[]>([]);
  const report = useRef(onError);
  report.current = onError;

  useEffect(() => {
    setActive([]);
    report.current(null);
    if (!url || format === 'ass' || delivery?.kind === 'burn-in') return;
    const controller = new AbortController();
    let complete = false;
    let loading = false;
    let nextPoll = 0;
    let windowStart = -1;
    let previous: SubtitleTextCue[] = [];
    let index = new SubtitleCueIndex([]);
    const update = () => {
      if (!Number.isFinite(player.currentTime)) return;
      const now = titleTime(player.currentTime, origin);
      const window = Math.floor(now / 60) * 60;
      if (!complete && windowStart !== window) {
        index = new SubtitleCueIndex([]);
        windowStart = window;
        nextPoll = 0;
      }
      const current = index.active(now);
      if (current.length !== previous.length || current.some((cue, i) => cue !== previous[i])) {
        previous = current;
        setActive(current);
      }
      if (complete || loading || Date.now() < nextPoll) return;
      loading = true;
      const from = windowStart;
      nextPoll = Date.now() + 2000;
      void (async () => {
        try {
          const target = mediaReference(url);
          if (format === 'webvtt-window') {
            target.searchParams.set('ether_window', '1');
            target.searchParams.set('from_ms', String(from * 1000));
          }
          const response = await mediaRequest(target.href, { signal: controller.signal });
          if (response.status === 503) return;
          if (!response.ok) throw new Error('Subtitle request failed');
          const document = await response.text();
          if (document.length > 8 * 1024 * 1024) throw new Error('Subtitle document exceeds size bound');
          if (controller.signal.aborted || from !== windowStart) return;
          index = new SubtitleCueIndex(parseTextSubtitles(document, 'webvtt'));
          complete = format !== 'webvtt-window' || response.headers.get('X-Ether-Subtitle-Complete') === '1';
          report.current(null);
        } catch {
          if (!controller.signal.aborted) report.current('Vega could not load the selected subtitles');
        } finally {
          loading = false;
        }
      })();
    };
    const tick = setInterval(update, 250);
    return () => { controller.abort(); clearInterval(tick); };
  }, [url, player, origin, format, delivery?.kind]);

  if (!active.length) return null;
  return <View pointerEvents="none" style={[styles.overlay, { left: insets?.left ?? 0, right: insets?.right ?? 0, bottom: 24 + (insets?.bottom ?? 0) }]}>
    {active.map((cue, index) => <Text key={index} style={[styles.caption, { textAlign: cue.align }]}>
      {cue.runs.map(({ text, style }, run) => <Text key={run} style={{
        color: style.color, fontWeight: style.bold ? 'bold' : undefined, fontStyle: style.italic ? 'italic' : undefined,
        textDecorationLine: style.underline ? 'underline' : undefined,
      }}>{text}</Text>)}
    </Text>)}
  </View>;
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', alignItems: 'center' },
  caption: { backgroundColor: '#000c', color: '#fff', fontSize: 24, paddingHorizontal: 8 },
});
