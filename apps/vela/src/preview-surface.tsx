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
export function PreviewSurface({ url, card, onEnded, onAspectChange, onVideoAspect, leaving = false, leaveDelay = 0 }: React.ComponentProps<PreviewSource['Surface']>) {
  const opacity = useRef(new Animated.Value(0)).current;
  const visible = useRef(false);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number }>();
  const [presenting, setPresenting] = useState(false);
  const callbacks = useRef({ onEnded, onAspectChange, onVideoAspect, leaving, isCard: !!card });
  callbacks.current = { onEnded, onAspectChange, onVideoAspect, leaving, isCard: !!card };
  const picture = card && naturalSize && cardPreviewPicture(naturalSize, card.artworkHeight, card.maxWidth, card.activePicture);
  const preview = useMemo(() => ({ url, mimeType: 'video/mp4', expiresAt: NO_EXPIRY, loop: false, startSeconds: 10 }), [url]);
  const show = useCallback((playing: boolean, aspect = 16 / 9) => {
    if (callbacks.current.leaving || visible.current === playing) return;
    visible.current = playing;
    Animated.timing(opacity, { toValue: playing ? 1 : 0, duration: playing ? 450 : CARD_FADE_OUT_MS, easing: EASE, useNativeDriver: true })
      .start(({ finished }) => {
        if (finished && !callbacks.current.leaving) callbacks.current.onAspectChange?.(playing ? aspect : 0);
      });
  }, [opacity]);
  const cardAspect = picture?.cardAspect;
  useEffect(() => {
    if (cardAspect !== undefined) show(presenting, cardAspect);
  }, [cardAspect, presenting, show]);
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
    if (!callbacks.current.isCard) {
      if (width && height && width > 0 && height > 0) callbacks.current.onVideoAspect?.(width / height);
      show(playing);
    }
    else if (!callbacks.current.leaving) {
      setPresenting(playing);
      if (width && height && width > 0 && height > 0) {
        setNaturalSize(previous => previous?.width === width && previous.height === height ? previous : { width, height });
      }
    }
    if (value.state === 'ended' || value.state === 'failed') callbacks.current.onEnded?.();
  }, [show]);
  const failed = useCallback(() => {
    if (!callbacks.current.isCard) show(false);
    callbacks.current.onEnded?.();
  }, [show]);
  const player = <VelaPlayerView preview={preview} command={leaving ? PAUSE : undefined}
    style={picture ? [styles.frame, picture.frame] : StyleSheet.absoluteFill} onSnapshot={snapshot} onError={failed} />;
  return <Animated.View style={[StyleSheet.absoluteFill, card && styles.card, { opacity }]} pointerEvents="none">
    {/* Keep the same native parent across the geometry update so the presented texture survives it. */}
    {card ? <View collapsable={false} style={[styles.clip, picture?.viewport ?? StyleSheet.absoluteFill]}>{player}</View> : player}
  </Animated.View>;
}

const styles = StyleSheet.create({
  card: { alignItems: 'center', justifyContent: 'center' },
  clip: { flexShrink: 0, overflow: 'hidden' },
  frame: { position: 'absolute' },
});
