import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { msg, time } from '@vela/core';
import type { PlayerLook } from './look';
import { pausedInfoHeight, playbackEndsAt } from './paused-info-model';
import { PAUSED_INFO_TEST_ID, pausedRailGeometry } from './paused-rails-model';
import type { PlayerView } from './present';

export interface PausedInfoContentProps {
  look: PlayerLook;
  episodeLine: string;
  view: Pick<PlayerView, 'position' | 'duration' | 'speed' | 'pausedStreams'>;
  live: boolean;
  /** Horizontal inset inside the shared single-row paused accessory container. */
  paddingHorizontal?: number;
  showEpisode?: boolean;
  showStream?: boolean;
  onClockWidth?(width: number): void;
  /** Reports the episode and stream lines' unwrapped widths so the row can keep each whole or drop it. */
  onLineWidths?(widths: { episode: number; stream: number }): void;
}

/** Inline Info slot content (episode line, audio/subtitle chips, clock and ends-at) rendered inside the single paused row. */
export function PausedInfoContent({
  look, episodeLine, view, live, paddingHorizontal, showEpisode = true, showStream = true, onClockWidth, onLineWidths,
}: PausedInfoContentProps) {
  const [now, setNow] = useState(Date.now);
  const [episodeWidth, setEpisodeWidth] = useState<number>();
  const [streamWidth, setStreamWidth] = useState<number>();
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const end = playbackEndsAt(now, view.position, view.duration, view.speed, live);
  const geom = pausedRailGeometry(look.radiusCard, look.size);
  const lineHeight = Math.max(look.size(17), look.factLineHeight);
  const text = { ...look.factText(look.ink), lineHeight, includeFontPadding: false };
  const streamLine = [view.pausedStreams?.audio, view.pausedStreams?.subtitle].filter(Boolean).join(' · ');
  const clockText = { ...text, fontVariant: ['tabular-nums' as const], textAlign: 'right' as const };
  const inset = paddingHorizontal ?? geom.cardInset;
  const measuredEpisode = episodeLine ? episodeWidth : 0;
  const measuredStream = streamLine ? streamWidth : 0;
  useEffect(() => {
    if (measuredEpisode !== undefined && measuredStream !== undefined) {
      onLineWidths?.({ episode: measuredEpisode, stream: measuredStream });
    }
  }, [measuredEpisode, measuredStream, onLineWidths]);
  // Keep both columns in the same flex row as the tabs so the clock gets its intrinsic width.
  return (
    <>
      {onLineWidths ? (
        // Unwrapped copies, never seen or announced: their widths decide whether each line fits whole.
        <View
          pointerEvents="none"
          focusable={false}
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={{ position: 'absolute', left: 0, top: 0, width: 10000, opacity: 0, alignItems: 'flex-start' }}
        >
          {episodeLine ? <Text numberOfLines={1} style={text} onLayout={event => setEpisodeWidth(event.nativeEvent.layout.width)}>{episodeLine}</Text> : null}
          {streamLine ? <Text numberOfLines={1} style={text} onLayout={event => setStreamWidth(event.nativeEvent.layout.width)}>{streamLine}</Text> : null}
        </View>
      ) : null}
      <View
        pointerEvents="none"
        focusable={false}
        style={{
          flex: 1,
          minWidth: 0,
          gap: look.size(3),
          marginStart: showEpisode || showStream ? inset : 0,
          marginEnd: showEpisode || showStream ? look.size(8) : 0,
        }}
      >
        {showEpisode && episodeLine ? <Text numberOfLines={1} style={text}>{episodeLine}</Text> : null}
        {showStream && streamLine ? <Text numberOfLines={1} style={[text, { color: look.inkSecondary }]}>{streamLine}</Text> : null}
      </View>
      <View
        testID={PAUSED_INFO_TEST_ID}
        pointerEvents="none"
        focusable={false}
        onLayout={onClockWidth ? event => onClockWidth(event.nativeEvent.layout.width) : undefined}
        style={{ flexShrink: 0, marginEnd: inset }}
      >
        <Text numberOfLines={1} style={clockText}>{time(now)}</Text>
        {end === undefined ? null : (
          <Text numberOfLines={1} style={[clockText, { color: look.inkSecondary }]}>
            {msg('player.pause.endsAt', { time: time(end) })}
          </Text>
        )}
      </View>
    </>
  );
}

interface Props {
  look: PlayerLook;
  episodeLine: string;
  view: Pick<PlayerView, 'position' | 'duration' | 'speed' | 'pausedStreams'>;
  live: boolean;
  bottom: number;
  zIndex?: number;
}

export function PausedInfo({ look, episodeLine, view, live, bottom, zIndex }: Props) {
  const geom = pausedRailGeometry(look.radiusCard, look.size);
  return (
    <View
      pointerEvents="none"
      focusable={false}
      style={{
        position: 'absolute',
        left: look.gutter,
        right: look.gutter,
        bottom,
        zIndex,
        height: pausedInfoHeight(look),
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: geom.rowRadius,
        backgroundColor: look.page,
        overflow: 'hidden',
      }}
    >
      <PausedInfoContent look={look} episodeLine={episodeLine} view={view} live={live} />
    </View>
  );
}
