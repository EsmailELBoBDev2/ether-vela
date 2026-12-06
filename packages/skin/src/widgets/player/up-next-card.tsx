import { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle } from 'react-native-svg';
import { msg, number, type Card } from '@vela/core';
import { ChromeButton } from './button';
import type { PlayerLook } from './look';
import type { Strip } from './up-next-strips';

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
  play(): void;
  dismiss(): void;
}

export function UpNextCard({ episode, look, width, height, deadline, remainingMs, countdownMs, waitingForEnd, prompt, preferPlay, play, dismiss }: Props) {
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

  const portrait = height > width;
  const compact = height < 400 || width < 540;
  const inset = Math.round(Math.min(width * 0.065, look.size(96)));
  const titleSize = compact ? 30 : width < 850 ? 42 : 58;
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
      <Animated.View pointerEvents="box-none" style={{ position: 'absolute', left: inset, right: inset,
        bottom: Math.max(16, Math.round(height * (portrait ? 0.14 : 0.09))),
        maxWidth: Math.round(width * (portrait ? 1 : 0.74)),
        gap: look.size(compact ? 4 : 9),
        transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [look.size(20), 0] }) }] }}>
        <Text accessibilityRole="header" style={[look.text(compact ? 12 : 14, 700, look.accent),
          { letterSpacing: look.size(2), textTransform: 'uppercase' }]}>{screenTitle}</Text>
        {episode.showName ? <Text numberOfLines={1} style={look.text(compact ? 14 : 19, 600)}>{episode.showName}</Text> : null}
        <Text testID="player-up-next-title" numberOfLines={compact && !portrait ? 1 : 2}
          style={look.display(titleSize)}>{episode.name}</Text>
        {metadata ? <Text numberOfLines={1} style={look.text(compact ? 13 : 16, 600, look.inkSecondary)}>{metadata}</Text> : null}
        {episode.summary ? <Text testID="player-up-next-summary" numberOfLines={1}
          style={look.text(compact ? 13 : 17, 400, look.inkSecondary)}>{episode.summary}</Text> : null}
        <View pointerEvents="box-none" style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
          gap: look.size(compact ? 8 : 16), marginTop: look.size(compact ? 6 : 14) }}>
          <ChromeButton look={look} icon="play" label={playLabel} text={playLabel} size={compact ? 54 : 62} primary roomy preferred={preferPlay}
            testID="player-up-next-play" onPress={play}
            leading={showCountdown ? ink => <CountdownRing look={look} ink={ink} deadline={deadline} remainingMs={remainingMs} countdownMs={countdownMs} /> : undefined} />
          <ChromeButton look={look} icon="back" label={keepLabel} text={keepLabel} roomy size={44}
            testID="player-up-next-keep" onPress={dismiss} />
        </View>
        {showCountdown ? <CountdownText look={look} deadline={deadline} remainingMs={remainingMs} countdownMs={countdownMs} /> : null}
      </Animated.View>
    </Animated.View>
  );
}

export function UpNextBackdrop({ episode, look, progress, portrait, around }: {
  episode: Card; look: PlayerLook; progress: Animated.Value; portrait: boolean;
  /** Where the video is composited beneath the page: draw only these strips around the inset. */
  around?: { strips: Strip[]; width: number; height: number };
}) {
  const art = episode.backdrop || episode.thumbnail || episode.poster;
  const layer = <>
    {art ? <Image testID="player-up-next-art" source={{ uri: art }} contentFit="cover" contentPosition={portrait ? 'top center' : 'center'}
      style={portrait ? { width: '100%', height: '68%' } : StyleSheet.absoluteFill} /> : null}
    <LinearGradient colors={portrait ? ['transparent', look.page, look.page] : [look.page, look.scrim, 'transparent']}
      locations={portrait ? [0.17, 0.68, 1] : [0, 0.34, 0.86]}
      end={portrait ? { x: 0, y: 1 } : { x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
    {!portrait ? <LinearGradient colors={['transparent', look.page]} locations={[0.4, 0.94]}
      style={StyleSheet.absoluteFill} /> : null}
  </>;
  if (!around) {
    return (
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: look.page, opacity: progress }]}>
        {layer}
      </Animated.View>
    );
  }
  // Each strip clips one stage-sized copy of the layer, shifted so the copies line up; the same
  // progress that moves the picture moves the strips' edges, in the same animation frame.
  const at = (from: number, to: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: progress }]}>
      {around.strips.map(({ key, from, to }) => (
        <Animated.View key={key} style={{ position: 'absolute', overflow: 'hidden',
          left: at(from.left, to.left), top: at(from.top, to.top), right: at(from.right, to.right), bottom: at(from.bottom, to.bottom) }}>
          <Animated.View style={{ position: 'absolute', width: around.width, height: around.height, backgroundColor: look.page,
            left: at(-from.left, -to.left), top: at(-from.top, -to.top) }}>
            {layer}
          </Animated.View>
        </Animated.View>
      ))}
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
