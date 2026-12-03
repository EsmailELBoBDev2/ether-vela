// Fade once playback supplies a frame. Freeze the last frame when the card loses intent,
// and release the player as soon as the card's reverse transition finishes.
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { VelaPlayerView } from '@vela/player';
import type { Command, Snapshot } from '@vela/player-api';
import { CARD_FADE_OUT_MS } from '@vela/skin/src/widgets/common/preview';

const NO_EXPIRY = '9999-12-31T00:00:00.000Z';
const PAUSE: Command = { id: 1, type: 'pause' };
const EASE = Easing.bezier(0.25, 0.1, 0.25, 1);
// Some trailers encode a 2.40:1 picture inside a 16:9 frame. Aspect fill sees
// those bars as part of the picture. Crop them inside the card's artwork clip.
const CARD_PICTURE_SCALE = 2.40 / (16 / 9);

export function PreviewSurface({ url, onEnded, onFadeIn, leaving = false, leaveDelay = 0 }: {
  url: string;
  onEnded?: () => void;
  onFadeIn?: (aspect: number) => void;
  leaving?: boolean;
  leaveDelay?: number;
}) {
  const opacity = useRef(new Animated.Value(0)).current;
  const visible = useRef(false);
  const callbacks = useRef({ onEnded, onFadeIn, leaving });
  callbacks.current = { onEnded, onFadeIn, leaving };
  const preview = useMemo(() => ({ url, mimeType: 'video/mp4', expiresAt: NO_EXPIRY, loop: false, startSeconds: 10 }), [url]);
  const show = useCallback((playing: boolean, aspect = 16 / 9) => {
    if (callbacks.current.leaving || visible.current === playing) return;
    visible.current = playing;
    Animated.timing(opacity, { toValue: playing ? 1 : 0, duration: playing ? 450 : CARD_FADE_OUT_MS, easing: EASE, useNativeDriver: true })
      .start(({ finished }) => {
        if (finished && playing && !callbacks.current.leaving) callbacks.current.onFadeIn?.(aspect);
      });
  }, [opacity]);
  useEffect(() => {
    if (!leaving) return;
    opacity.stopAnimation();
    const fade = Animated.timing(opacity, { toValue: 0, duration: CARD_FADE_OUT_MS, delay: leaveDelay, easing: EASE, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [leaving, leaveDelay, opacity]);
  const snapshot = useCallback((value: Snapshot) => {
    const { width, height } = value.video ?? {};
    if (!callbacks.current.onFadeIn || !visible.current) show(value.state === 'playing' && !value.waiting, width && height ? width / height : undefined);
    if (value.state === 'ended' || value.state === 'failed') callbacks.current.onEnded?.();
  }, [show]);
  const failed = useCallback(() => {
    if (!callbacks.current.onFadeIn) show(false);
    callbacks.current.onEnded?.();
  }, [show]);
  return <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="none">
    <VelaPlayerView preview={preview} command={leaving ? PAUSE : undefined} style={onFadeIn ? styles.cardPicture : StyleSheet.absoluteFill}
      onSnapshot={snapshot} onError={failed} />
  </Animated.View>;
}

const styles = StyleSheet.create({
  cardPicture: { ...StyleSheet.absoluteFillObject, transform: [{ scale: CARD_PICTURE_SCALE }] },
});
