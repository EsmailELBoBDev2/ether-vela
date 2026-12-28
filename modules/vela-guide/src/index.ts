import { Platform, processColor, useWindowDimensions } from 'react-native';
import Animated, { useEvent } from 'react-native-reanimated';
import { requireNativeModule, requireNativeViewManager } from 'expo-modules-core';
import { useImage, type ImageRef } from 'expo-image';
import { createElement, memo, useMemo, useRef, type ComponentType } from 'react';
import type { GuideRowDrawingProps, RowDrawing } from '@vela/skin/src/widgets/guide/drawing';

import type { PagePaintSurface as PagePaintComponent } from '@vela/skin/src/page-paint';
import type { ViewProps } from 'react-native';

export const writeGuideTrace = Platform.OS === 'ios' && process.env.EXPO_PUBLIC_VELA_GUIDE_DIAGNOSTICS === '1'
  ? requireNativeModule<{ writeGuideTrace(line: string): void }>('VelaGuide').writeGuideTrace
  : undefined;

const AndroidPagePaint = Platform.OS === 'android' && Platform.isTV
  ? requireNativeViewManager<ViewProps & { paint: string; image: ImageRef | null }>('VelaGuide', 'VelaPagePaintView') : undefined;
const ignorePageArtworkError = () => {};

export const PagePaintSurface: PagePaintComponent | undefined = AndroidPagePaint && memo(function PagePaintSurface(props) {
  return createElement(PagePaintImage, { ...props, key: props.composition.uri });
});

function PagePaintImage({ composition, ...view }: React.ComponentProps<PagePaintComponent>) {
  const image = useImage(composition.uri, { maxWidth: 1600, maxHeight: 900, onError: ignorePageArtworkError });
  const paint = useMemo(() => JSON.stringify({
    fill: processColor(composition.fill),
    layers: composition.layers.map(layer => 'colors' in layer
      ? { ...layer, colors: layer.colors.map(processColor) }
      : layer),
  }), [composition]);
  return createElement(AndroidPagePaint!, { ...view, paint, image });
}

type NativeDrawing = Omit<RowDrawing, 'colours' | 'cells'> & {
  colours: Record<string, ReturnType<typeof processColor>>;
  cells: (Omit<RowDrawing['cells'][number], 'tone'> & { tone: ReturnType<typeof processColor> })[];
};
const Native = Platform.OS === 'ios' && Platform.isTV
  ? requireNativeViewManager<Omit<GuideRowDrawingProps, 'drawing'> & { drawing: NativeDrawing }>('VelaGuide') : undefined;

const AppleRow = memo(function AppleRow(props: GuideRowDrawingProps) {
  const drawing = useMemo(() => ({ ...props.drawing,
    colours: Object.fromEntries(Object.entries(props.drawing.colours).map(([key, value]) => [key, processColor(value)])),
    cells: props.drawing.cells.map(cell => ({ ...cell, tone: processColor(cell.tone || 'transparent') })),
  }), [props.drawing]);
  return Native ? createElement(Native, { ...props, drawing }) : null;
});

/** Drawing only. The host keeps all guide data, navigation and focus in shared TypeScript. */
export const GuideRowDrawing: ComponentType<GuideRowDrawingProps> | undefined = Native ? AppleRow : undefined;

import { nativeGuideRowUpdates } from '@vela/skin/src/widgets/guide/native-data';
import type { NativeGuideGroupStripProps, NativeGuideProps, NativeGuideSurface } from '@vela/skin/src/widgets/guide/native-grid';
type WireProps = Omit<NativeGuideProps, 'channels' | 'data' | 'groups' | 'foldProgress'> & { lineup: string; data: string };
const AndroidSurface = Platform.OS === 'android' && Platform.isTV
  ? requireNativeViewManager<WireProps & { onDataApplied(event: { nativeEvent: { delivery: number } }): void }>('VelaGuide') : undefined;
const AndroidTouchSurface = Platform.OS === 'android' && !Platform.isTV
  ? Animated.createAnimatedComponent(requireNativeViewManager<Omit<WireProps, 'onExit'> & {
    groups?: string;
    onFoldProgress?: (event: { nativeEvent: { progress: number } }) => void;
  }>('VelaGuide', 'VelaGuideTouchView')) : undefined;
const AndroidGroupStrip = AndroidTouchSurface
  ? requireNativeViewManager<{ tabs: string; selected: string; style: NativeGuideProps['style'];
    onPick(event: { nativeEvent: { id: string } }): void }>('VelaGuide', 'GuideTouchGroupStrip') : undefined;
const AppleSurface = Platform.OS === 'ios'
  ? requireNativeViewManager<WireProps>('VelaGuide', 'VelaGuideCollectionView') : undefined;

function colours(palette: Record<string, string>) {
  return Object.fromEntries(Object.entries(palette).map(([key, value]) => [key, processColor(value)]));
}

function drawings(rows: NativeGuideProps['data']['drawings']) {
  return rows.map(drawing => ({ ...drawing, colours: colours(drawing.colours),
    cells: drawing.cells.map(cell => ({ ...cell, tone: processColor(cell.tone || 'transparent') })),
  }));
}

const AndroidGuide = AndroidSurface && Object.assign(memo(function AndroidGuide(props: NativeGuideProps) {
  const lineup = useMemo(() => JSON.stringify(props.channels), [props.channels]);
  const delivered = useRef({ serial: 0, confirmed: new Map<string, string>(),
    pending: new Map<number, { rows: Map<string, string>; writes: ReadonlyMap<string, string> }>() });
  const data = useMemo(() => {
    const state = delivered.current;
    if (state.pending.size >= 8) {
      state.pending.clear();
      state.confirmed.clear();
    }
    const { rows, drawings: paint, chrome, android, ...frame } = props.data;
    const bodies = new Map(rows.map((row, i) => [row.id, JSON.stringify([row, paint[i]])]));
    const writes = nativeGuideRowUpdates(bodies, state.confirmed, [...state.pending.values()].map(batch => batch.writes));
    const delivery = ++state.serial;
    state.pending.set(delivery, { rows: bodies, writes });
    const sample = paint[0];
    return JSON.stringify({ ...frame, delivery, chrome: colours(chrome),
      rows: rows.filter(row => writes.has(row.id)), drawings: drawings(paint.filter(row => writes.has(row.channelId))),
      drawingStyle: sample && { colours: colours(sample.colours), font: sample.font, titleSize: sample.titleSize, detailSize: sample.detailSize },
      android: android && { ...android, colours: colours(android.colours) },
    });
  }, [props.data]);
  const { channels: _channels, foldProgress: _fold, groups: _groups, ...surface } = props;
  return createElement(AndroidSurface, { ...surface, lineup, data, onDataApplied: ({ nativeEvent }) => {
    const state = delivered.current;
    const batch = state.pending.get(nativeEvent.delivery);
    if (!batch) return;
    state.confirmed = batch.rows;
    for (const serial of state.pending.keys()) if (serial <= nativeEvent.delivery) state.pending.delete(serial);
  } });
}), { selfDrawn: true });

let nextLineup = 0;
let nextData = 0;
const GroupStrip = AndroidGroupStrip && memo(function GroupStrip(props: NativeGuideGroupStripProps) {
  const { choices, label, look, side, small } = props;
  const { fontScale } = useWindowDimensions();
  const tabs = useMemo(() => JSON.stringify({ choices, label, role: 'tab',
    ink: processColor(look.ink), quiet: processColor(look.inkQuiet), accent: processColor(look.accent),
    font: look.font(550).fontFamily ?? '', bold: look.font(650).fontFamily ?? '',
    side: side + (small ? 0 : 6), gap: small ? 18 : 24,
  }), [choices, label, look, side, small]);
  return createElement(AndroidGroupStrip, { tabs, selected: props.selected,
    style: { height: 44 + Math.max(0, fontScale - 1) * 20, marginBottom: small ? 8 : 10 },
    onPick: ({ nativeEvent }) => props.onPick(nativeEvent.id) });
});

const AndroidTouchGuide = AndroidTouchSurface && Object.assign(memo(function AndroidTouchGuide(props: NativeGuideProps) {
  const { channels, foldProgress, groups, onExit: _exit, ...surface } = props;
  const groupsJson = useMemo(() => groups && JSON.stringify(groups), [groups]);
  const lineup = useMemo(() => {
    const generation = ++nextLineup;
    return { generation, json: JSON.stringify({ generation, channels }) };
  }, [channels]);
  const data = useMemo(() => JSON.stringify({ ...props.data, generation: ++nextData, lineup: lineup.generation,
    touch: props.data.touch && { ...props.data.touch, colours: colours(props.data.touch.colours) },
    android: props.data.android && { ...props.data.android, colours: colours(props.data.android.colours) },
    chrome: colours(props.data.chrome), drawings: drawings(props.data.drawings),
  }), [props.data, lineup.generation]);
  const fold = useEvent<{ progress: number }>(event => {
    'worklet';
    if (foldProgress) foldProgress.value = event.progress;
  }, ['onFoldProgress'], true);
  return createElement(AndroidTouchSurface, { ...surface, lineup: lineup.json, data, groups: groupsJson, onFoldProgress: fold as never });
}), { selfDrawn: true, touch: true, nativeFold: true, nativeGroups: true, GroupStrip });

const AppleGuide = AppleSurface && Object.assign(memo(function AppleGuide(props: NativeGuideProps) {
  const lineup = useMemo(() => {
    const generation = ++nextLineup;
    return { generation, json: JSON.stringify({ generation, channels: props.channels }) };
  }, [props.channels]);
  const data = useMemo(() => JSON.stringify({ ...props.data, generation: ++nextData, lineup: lineup.generation,
    touch: props.data.touch && { ...props.data.touch, colours: colours(props.data.touch.colours) },
    chrome: colours(props.data.chrome), drawings: drawings(props.data.drawings),
  }), [props.data, lineup.generation]);
  const { channels: _channels, foldProgress: _fold, groups: _groups, ...surface } = props;
  return createElement(AppleSurface, { ...surface, lineup: lineup.json, data });
}), { touch: !Platform.isTV });

export const GuideSurface: NativeGuideSurface | undefined = AndroidGuide ?? AndroidTouchGuide ?? AppleGuide;
