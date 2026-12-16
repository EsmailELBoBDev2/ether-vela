import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import { simpleArtworkUri } from './artwork-fit';
import { Image as StillImage, StyleSheet, View } from 'react-native';
import { paintBackground } from './background-paint';
import type { SkinHost } from './host';
import { homeWarmArtwork } from './home-heat';
import { viewerScrolledSince } from './opening-scroll';
import { viewerPressedSince } from './route-focus';
import { resolveUi } from './resolve/ui';

export function HomeWarmup({ host, onScroll }: { host: SkinHost; onScroll(listener: () => void): () => void }) {
  const rows = host.env.home?.rows;
  const artwork = useMemo(() => homeWarmArtwork(rows ?? []), [rows]);
  const ui = useMemo(() => resolveUi(host.doc.document.ui), [host.doc.document]);
  const tried = useRef(false);
  const next = useRef<() => void>(() => {});
  const [index, show] = useState(-1);

  useEffect(() => {
    show(-1);
    if (!artwork.length || tried.current) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let expiry: ReturnType<typeof setTimeout>;
    let idle: number | undefined;
    let position = 0;
    const opened = Date.now();
    const interrupted = () => viewerPressedSince(opened) || viewerScrolledSince(opened);
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(expiry);
      if (idle !== undefined) cancelIdleCallback(idle);
      show(-1);
    };
    const load = () => {
      if (stopped || interrupted() || position === artwork.length) return stop();
      show(position++);
      timer = setTimeout(advance, 600);
    };
    const advance = () => {
      if (stopped || idle !== undefined) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (typeof requestIdleCallback === 'function' && typeof cancelIdleCallback === 'function') {
          idle = requestIdleCallback(() => { idle = undefined; load(); });
        } else {
          load();
        }
      }, 64);
    };
    const unsubscribe = onScroll(() => { if (interrupted()) stop(); });
    next.current = advance;
    // Let the cover and first artwork settle. The job has a deadline even if the host stays busy.
    timer = setTimeout(() => {
      tried.current = true;
      advance();
    }, 250);
    expiry = setTimeout(stop, 3600);
    return () => {
      unsubscribe();
      stopped = true;
      clearTimeout(timer);
      clearTimeout(expiry);
      if (idle !== undefined) cancelIdleCallback(idle);
      next.current = () => {};
    };
  }, [artwork, onScroll]);

  const item = artwork[index];
  if (!item) return null;
  const source = host.image(item.image);
  const uri = simpleArtworkUri(source);
  const width = item.shape === 'landscape' ? 160 : 120;
  const height = item.shape === 'landscape' ? 90 : item.shape === 'square' ? 120 : 180;
  const radius = Math.max(4, ui.radiusControl);
  // Sample inside the rounded clip. Sampling its corner leaves the whole warm tile transparent.
  const inset = Math.min(radius + 2, Math.min(width, height) / 2);
  const box = {
    width, height, borderRadius: radius, overflow: 'hidden' as const,
    left: -inset, top: -inset,
    backgroundColor: ui.raised,
    boxShadow: `0px 0px 0px 1px ${ui.glassEdge}`,
  };
  return <View pointerEvents="none" aria-hidden importantForAccessibility="no-hide-descendants" style={styles.warm}>
    <View key={item.image} style={box}>
      {uri ? <StillImage source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" fadeDuration={0}
        onLoadEnd={() => next.current()} /> : source && <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover"
        onLoad={() => next.current()} onError={() => next.current()} />}
      {paintBackground(`linear-gradient(0deg, ${ui.scrim} 0%, transparent 100%)`, box)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  // A small clipped draw still exercises the image, rounded clip and scrim together.
  warm: { position: 'absolute', bottom: 0, right: 0, width: 2, height: 2, overflow: 'hidden', opacity: 0.01 },
});
