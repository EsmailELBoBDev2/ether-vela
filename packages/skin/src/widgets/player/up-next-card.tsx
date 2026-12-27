import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle } from 'react-native-svg';
import { msg, number, type Card } from '@vela/core';
import { ChromeButton } from './button';
import type { PlayerLook } from './look';
import { upNextPanelLayout } from './up-next-layout';

interface Props {
  episode: Card;
  look: PlayerLook;
  width: number;
  height: number;
  deadline: number | null;
  remainingMs: number;
  countdownMs: number;
  waitingForEnd: boolean;
  prompt: boolean;
  preferPlay: boolean;
  onLayout(event: LayoutChangeEvent): void;
  play(): void;
  dismiss(): void;
}

export function UpNextCard({ episode, look, width, height, deadline, remainingMs, countdownMs, waitingForEnd, prompt, preferPlay, onLayout, play, dismiss }: Props) {
  const [entrance] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (look.still) {
      entrance.setValue(1);
      return;
    }
    const animation = Animated.timing(entrance, {
      toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [entrance, look.still]);

  const layout = upNextPanelLayout(width, height, look.gutter, look.size(440), look.scale);
  const art = episode.thumbnail || episode.backdrop || episode.poster;
  const metadata = [
    episode.seasonNumberLabel && episode.episodeNumberLabel
      ? msg('player.nextEpisodeNumber', { season: episode.seasonNumberLabel, episode: episode.episodeNumberLabel })
      : '',
    episode.durationLabel,
  ].filter(Boolean).join('  ·  ');
  const showCountdown = !prompt && !waitingForEnd;
  const screenTitle = msg(prompt ? 'player.stillWatching' : 'player.upNext');
  const playLabel = msg(prompt ? 'player.continueWatching' : 'player.playNextNow');
  const keepLabel = msg('player.keepWatching');

  return (
    <Animated.View testID="player-up-next" pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { opacity: entrance }]}>
      <View testID="player-up-next-panel" onLayout={onLayout} pointerEvents="box-none" style={{ position: 'absolute', right: layout.inset,
        bottom: layout.inset, width: layout.width, padding: layout.padding, gap: layout.gap,
        borderRadius: look.radiusPanel, borderColor: look.glassEdge, borderWidth: 1, backgroundColor: look.popover }}>
        <View pointerEvents="none" style={{ flexDirection: 'row', alignItems: 'center', gap: layout.gap }}>
          {art ? <Image testID="player-up-next-art" source={{ uri: art }} contentFit="cover"
            style={{ width: layout.artWidth, aspectRatio: 16 / 9, borderRadius: look.radiusControl }} /> : null}
          <View style={{ flex: 1, minWidth: 0, gap: look.size(3) }}>
            <Text accessibilityRole="header" style={look.text(12, 700, look.accent)}>{screenTitle}</Text>
            <Text testID="player-up-next-title" numberOfLines={2} style={look.text(19, 700)}>{episode.name}</Text>
            {metadata ? <Text numberOfLines={1} style={look.text(12, 600, look.inkSecondary)}>{metadata}</Text> : null}
            {episode.summary ? <Text testID="player-up-next-summary" numberOfLines={1}
              style={look.text(12, 400, look.inkSecondary)}>{episode.summary}</Text> : null}
          </View>
        </View>
        <View pointerEvents="box-none" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
          gap: layout.gap }}>
          <ChromeButton look={look} icon="play" label={playLabel} text={playLabel} size={44} primary roomy preferred={preferPlay}
            testID="player-up-next-play" onPress={play}
            leading={showCountdown ? ink => <CountdownRing look={look} ink={ink} deadline={deadline} remainingMs={remainingMs} countdownMs={countdownMs} /> : undefined} />
          <ChromeButton look={look} icon="back" label={keepLabel} text={keepLabel} roomy size={44}
            testID="player-up-next-keep" onPress={dismiss} />
        </View>
        {showCountdown ? <CountdownText look={look} deadline={deadline} remainingMs={remainingMs} countdownMs={countdownMs} /> : null}
      </View>
    </Animated.View>
  );
}

interface CountdownProps {
  look: PlayerLook;
  deadline: number | null;
  remainingMs: number;
  countdownMs: number;
}

function useCountdown({ deadline, remainingMs }: CountdownProps, interval: number) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (deadline === null) return;
    setNow(performance.now());
    const tick = setInterval(() => setNow(performance.now()), interval);
    return () => clearInterval(tick);
  }, [deadline, interval]);
  return (deadline === null ? remainingMs : Math.max(0, Math.min(remainingMs, deadline - now))) / 1000;
}

function CountdownText(props: CountdownProps) {
  const seconds = Math.ceil(useCountdown(props, 125));
  return <Text testID="player-up-next-seconds" style={[props.look.text(15, 600, props.look.inkSecondary),
    { fontVariant: ['tabular-nums'] }]}>
    {msg('player.upNextStartsIn', { seconds: number(seconds) })}
  </Text>;
}

function CountdownRing({ ink, ...props }: CountdownProps & { ink: string }) {
  const seconds = useCountdown(props, props.look.still ? 125 : 40);
  const size = props.look.size(props.look.small ? 32 : 40);
  const radius = 12;
  const length = 2 * Math.PI * radius;
  return (
    <View accessible={false} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox="0 0 28 28" style={StyleSheet.absoluteFill}>
        <Circle cx={14} cy={14} r={radius} fill="none" stroke={ink} strokeOpacity={0.22} strokeWidth={2} />
        <Circle cx={14} cy={14} r={radius} fill="none" stroke={ink} strokeWidth={2}
          strokeLinecap="round" strokeDasharray={[length, length]} strokeDashoffset={length * (1 - seconds * 1000 / props.countdownMs)}
          rotation={-90} origin="14, 14" />
      </Svg>
      <Text style={[props.look.text(17, 700, ink), { fontVariant: ['tabular-nums'] }]}>{number(Math.ceil(seconds))}</Text>
    </View>
  );
}
