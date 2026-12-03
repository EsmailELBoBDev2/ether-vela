// Fade once playback supplies a frame. Freeze the last frame when the card loses intent,
// and release the player as soon as the card's reverse transition finishes.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { VelaPlayerView } from '@vela/player';
import type { Command, Snapshot } from '@vela/player-api';
import { CARD_FADE_OUT_MS, type PreviewSource } from '@vela/skin/src/widgets/common/preview';
import { cardPreviewPicture } from './card-preview-picture';

const NO_EXPIRY = '9999-12-31T00:00:00.000Z';
const PAUSE: Command = { id: 1, type: 'pause' };
const EASE = Easing.bezier(0.25, 0.1, 0.25, 1);
export function PreviewSurface({ url, card, onEnded, onFadeIn, leaving = false, leaveDelay = 0 }: React.ComponentProps<PreviewSource['Surface']>) {
  const opacity = useRef(new Animated.Value(0)).current;
  const visible = useRef(false);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number }>();
  const callbacks = useRef({ onEnded, onFadeIn, leaving, isCard: !!card });
  callbacks.current = { onEnded, onFadeIn, leaving, isCard: !!card };
  const picture = card && naturalSize && cardPreviewPicture(naturalSize, card.artworkHeight, card.maxWidth, card.activePicture);
  const preview = useMemo(() => ({ url, mimeType: 'video/mp4', expiresAt: NO_EXPIRY, loop: false, startSeconds: 10 }), [url]);
  const show = useCallback((playing: boolean, aspect = 16 / 9) => {
    if (callbacks.current.leaving || visible.current === playing) return;
    visible.current = playing;
    Animated.timing(opacity, { toValue: playing ? 1 : 0, duration: playing ? 450 : CARD_FADE_OUT_MS, easing: EASE, useNativeDriver: true })
      .start(({ finished }) => {
        if (finished && playing && !callbacks.current.leaving) callbacks.current.onFadeIn?.(aspect);
      });
  }, [opacity]);
  const cardAspect = picture?.cardAspect;
  useEffect(() => {
    if (cardAspect !== undefined) show(true, cardAspect);
  }, [cardAspect, show]);
  useEffect(() => {
    if (!leaving) return;
    opacity.stopAnimation();
    const fade = Animated.timing(opacity, { toValue: 0, duration: CARD_FADE_OUT_MS, delay: leaveDelay, easing: EASE, useNativeDriver: true });
    fade.start();
    return () => fade.stop();
  }, [leaving, leaveDelay, opacity]);
  const snapshot = useCallback((value: Snapshot) => {
    const { width, height } = value.video ?? {};
    const playing = value.state === 'playing' && !value.waiting;
    if (!callbacks.current.isCard) show(playing);
    else if (playing && !callbacks.current.leaving && width && height && width > 0 && height > 0) {
      setNaturalSize(previous => previous?.width === width && previous.height === height ? previous : { width, height });
    }
    if (value.state === 'ended' || value.state === 'failed') callbacks.current.onEnded?.();
  }, [show]);
  const failed = useCallback(() => {
    if (!callbacks.current.onFadeIn) show(false);
    callbacks.current.onEnded?.();
  }, [show]);
  const player = <VelaPlayerView preview={preview} command={leaving ? PAUSE : undefined}
    style={picture ? [styles.frame, picture.frame] : StyleSheet.absoluteFill} onSnapshot={snapshot} onError={failed} />;
  return <Animated.View style={[StyleSheet.absoluteFill, card && styles.card, { opacity }]} pointerEvents="none">
    {card ? <View style={picture ? [styles.clip, picture.viewport] : StyleSheet.absoluteFill}>{player}</View> : player}
  </Animated.View>;
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' },
  clip: { flexShrink: 0, overflow: 'hidden' },
  frame: { position: 'absolute' },
});
