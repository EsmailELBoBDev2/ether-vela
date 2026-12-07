import { useIsFocused } from 'expo-router';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { fontFace } from '@vela/skin/src/fonts';
import { resolveUi } from '@vela/skin/src/resolve/ui';
import { useVela } from './vela';
import { presentSeasonOpening, type SeasonOpenings } from './detail-season';

export function afterOpeningFrame(render: FrameRequestCallback, request = requestAnimationFrame, cancel = cancelAnimationFrame): () => void {
  let second = 0;
  const first = request(() => { second = request(render); });
  return () => { cancel(first); if (second) cancel(second); };
}

export function SeasonOpening({ title, preview = false }: { title?: string; preview?: boolean }) {
  const block = useVela().doc?.document.ui;
  const ui = useMemo(() => resolveUi(block), [block]);
  const { width, height } = useWindowDimensions();
  const small = width < 640;
  return (
    <View testID={preview ? undefined : 'title-loading-skeleton'} pointerEvents="none"
      accessibilityElementsHidden={preview} importantForAccessibility={preview ? 'no-hide-descendants' : undefined}
      style={{
        flex: 1, marginHorizontal: small ? 0 : width * .035, marginVertical: small ? 0 : height * .05,
        backgroundColor: ui.page, borderRadius: ui.radiusPanel, paddingHorizontal: width * .07,
        paddingTop: Math.min(240, height * .26), gap: 18,
      }}>
      {title ? <Text accessibilityRole="header" testID={preview ? undefined : 'title-opening-heading'} style={{
        ...fontFace(ui.fontDisplay, '400', false), fontSize: small ? 36 : 56, color: ui.ink,
      }}>{title}</Text> : <View style={{ width: '55%', height: 44, backgroundColor: ui.skeleton, borderRadius: 8 }} />}
      <View style={{ width: '28%', height: 12, backgroundColor: ui.skeleton, borderRadius: 4 }} />
    </View>
  );
}

/** Show the next heading in the already mounted frame while its new route is being mounted. */
export function SeasonOpeningPreview({ source, openings, children }: { source: string; openings: SeasonOpenings; children: ReactNode }) {
  const focused = useIsFocused();
  const [title, setTitle] = useState('');
  const pending = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!focused) return;
    return presentSeasonOpening(openings, source, (title, navigate) => {
      if (pending.current) return;
      pending.current = navigate;
      setTitle(title);
    });
  }, [openings, source, focused]);
  useEffect(() => {
    if (focused) return;
    pending.current = null;
    setTitle('');
  }, [focused]);
  useLayoutEffect(() => {
    if (title && focused && process.env.EXPO_PUBLIC_VELA_GUIDE_DIAGNOSTICS === '1') {
      console.info('Vela nav profile', 'season opening layout effect', Date.now(), 'heading');
    }
  }, [title, focused]);
  useEffect(() => {
    if (!title || !focused) return;
    return afterOpeningFrame(() => pending.current?.());
  }, [title, focused]);
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, opacity: title ? 0 : 1 }}>{children}</View>
      {title ? <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
        <SeasonOpening title={title} preview />
      </View> : null}
    </View>
  );
}
