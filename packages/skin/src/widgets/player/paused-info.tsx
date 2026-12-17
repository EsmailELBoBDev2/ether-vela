import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { msg, time } from '@vela/core';
import type { PlayerLook } from './look';
import { playbackEndsAt } from './paused-info-model';
import type { PlayerView } from './present';

export function pausedInfoHeight(look: PlayerLook): number {
  return Math.max(look.size(17), look.factLineHeight) * 2 + look.size(18);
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
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const end = playbackEndsAt(now, view.position, view.duration, view.speed, live);
  const lineHeight = Math.max(look.size(17), look.factLineHeight);
  const text = { ...look.factText(look.ink), lineHeight, includeFontPadding: false };
  const clockText = { ...text, fontVariant: ['tabular-nums' as const], textAlign: 'right' as const };
  return (
    <View testID="player-paused-info" pointerEvents="none" focusable={false}
      style={{
        position: 'absolute', left: look.gutter, right: look.gutter, bottom, zIndex,
        height: pausedInfoHeight(look), flexDirection: 'row', alignItems: 'center',
        gap: look.size(8), paddingHorizontal: look.size(8), borderRadius: look.radiusControl, backgroundColor: look.page,
      }}>
      <View style={{ flex: 1, minWidth: 0, gap: look.size(3) }}>
        {episodeLine ? <Text numberOfLines={1} style={text}>{episodeLine}</Text> : null}
        <View style={{ flexDirection: 'row', gap: look.size(4) }}>
          {[view.pausedStreams?.audio, view.pausedStreams?.subtitle].map((label, index) => label ? (
            <View key={index} style={{ flexShrink: 1, minWidth: 0, backgroundColor: look.glass,
              paddingHorizontal: look.size(5), paddingVertical: look.size(2), borderRadius: look.radiusControl }}>
              <Text numberOfLines={1} style={text}>{label}</Text>
            </View>
          ) : null)}
        </View>
      </View>
      <View style={{ maxWidth: '44%' }}>
        <Text numberOfLines={1} style={clockText}>{time(now)}</Text>
        {end === undefined ? null : (
          <Text numberOfLines={1} style={[clockText, { color: look.inkSecondary }]}>
            {msg('player.pause.endsAt', { time: time(end) })}
          </Text>
        )}
      </View>
    </View>
  );
}
