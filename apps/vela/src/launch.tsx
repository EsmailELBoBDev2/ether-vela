// The first launch stands above every skin, then dissolves and unmounts for good.
import { useEffect, useReducer, type ReactNode } from 'react';
import { Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import Animated, { useReducedMotion, type CSSAnimationProperties } from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { LaunchArt } from './launch-art';
import { advanceLaunch, LAUNCH_DRAW_LIMIT_MS, type LaunchStage } from './launch-state';
import { holdLaunch, LaunchInteractive, pageDrawn, settleLaunch, usePageDrawn } from '@vela/skin/src/launch-signal';

const fadeIn = { from: { opacity: 0 }, to: { opacity: 1 } };
const fadeOut = { from: { opacity: 1 }, to: { opacity: 0 } };
function fade(out: boolean, duration: number): CSSAnimationProperties {
  return { animationName: out ? fadeOut : fadeIn, animationDuration: duration, animationTimingFunction: 'ease-out', animationFillMode: 'both' };
}
interface LaunchBranding { name?: string; wordmark?: { url: string; dark?: string } }

export function LaunchGate({ ready, brandingReady, branding, scale, children }: { ready: boolean; brandingReady: boolean; branding?: LaunchBranding; scale: number; children: ReactNode }) {
  const still = useReducedMotion();
  const [stage, advance] = useReducer(advanceLaunch, 'waiting', (): LaunchStage => {
    holdLaunch();
    return 'waiting';
  });
  const visible = stage !== 'done';
  const duration = still ? 160 : 420;
  const drawn = usePageDrawn();
  useEffect(() => {
    if (!ready) return;
    // Read now, not from this render: a page can start waiting in the commit that made the app ready.
    if (pageDrawn()) { advance('ready'); return; }
    const timer = setTimeout(() => advance('ready'), LAUNCH_DRAW_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [ready, drawn]);
  useEffect(() => {
    if (stage !== 'exit') return;
    settleLaunch();
    const timer = setTimeout(() => advance('finish'), duration);
    return () => clearTimeout(timer);
  }, [stage, duration]);
  useEffect(() => () => settleLaunch(), []);
  return <View style={styles.root}>
    <Animated.View pointerEvents={visible ? 'none' : 'auto'} accessibilityElementsHidden={visible}
      {...(Platform.OS === 'web' ? { inert: visible } : {})}
      importantForAccessibility={visible ? 'no-hide-descendants' : 'auto'}
      style={[styles.root, { opacity: visible ? 0 : 1 }, stage === 'exit' && fade(false, duration)]}>
      <LaunchInteractive.Provider value={!visible}>{children}</LaunchInteractive.Provider>
    </Animated.View>
    {visible && <LaunchCover still={still} brandingReady={brandingReady} branding={branding} scale={scale} exiting={stage === 'exit'} duration={duration} />}
  </View>;
}
function LaunchCover({ still, brandingReady, branding, scale, exiting, duration }: { still: boolean; brandingReady: boolean; branding?: LaunchBranding; scale: number; exiting: boolean; duration: number }) {
  const { width, height } = useWindowDimensions();
  const wordmark = branding?.wordmark?.dark || branding?.wordmark?.url;
  const label = branding?.name || 'Vela';
  return <Animated.View testID="vela-launch" accessibilityRole="progressbar" accessibilityLabel={`${label} is loading`}
    accessibilityViewIsModal style={[styles.cover, exiting && fade(true, duration)]}>
    {Platform.OS === 'web' ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: 'radial-gradient(ellipse 60% 55% at 50% 46%, rgba(220,185,152,.10) 0%, rgba(9,11,14,0) 70%)' }]} /> : <Svg pointerEvents="none" width="100%" height="100%" style={StyleSheet.absoluteFill}>
      <Defs><RadialGradient id="launch-lift" gradientUnits="userSpaceOnUse" cx={width * 0.5} cy={height * 0.46} rx={width * 0.6} ry={height * 0.55}>
        <Stop offset="0" stopColor="#dcb998" stopOpacity={0.1}/><Stop offset="0.7" stopColor="#dcb998" stopOpacity={0}/>
      </RadialGradient></Defs><Rect width="100%" height="100%" fill="url(#launch-lift)"/>
    </Svg>}
    {!brandingReady ? null : wordmark
      ? <Image source={{ uri: wordmark }} contentFit="contain" style={[styles.wordmark, { maxWidth: 420 * scale, height: 120 * scale }]} accessibilityElementsHidden />
      : branding?.name
        ? <Text style={[styles.name, { fontSize: 38 * scale, paddingHorizontal: 24 * scale }]} accessibilityElementsHidden>{branding.name}</Text>
        : <LaunchArt width={width} height={height} still={still} scale={scale}/>}
  </Animated.View>;
}
const styles = StyleSheet.create({
  root: { flex: 1 },
  cover: { ...StyleSheet.absoluteFill, zIndex: 10000, backgroundColor: '#090b0e', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  wordmark: { width: '62%', },
  name: { color: '#f5f1e9', fontWeight: '700', textAlign: 'center' },
});
