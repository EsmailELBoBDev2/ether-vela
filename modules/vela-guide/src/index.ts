import { Platform, processColor } from 'react-native';
import Animated, { useEvent } from 'react-native-reanimated';
import { requireNativeViewManager } from 'expo-modules-core';
import { createElement, memo, useMemo, type ComponentType } from 'react';
import type { GuideRowDrawingProps, RowDrawing } from '@vela/skin/src/widgets/guide/drawing';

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

import type { NativeGuideProps, NativeGuideSurface } from '@vela/skin/src/widgets/guide/native-grid';
type WireProps = Omit<NativeGuideProps, 'channels' | 'data'> & { lineup: string; data: string };
const AndroidSurface = Platform.OS === 'android' && Platform.isTV
  ? requireNativeViewManager<WireProps>('VelaGuide') : undefined;
const AndroidTouchSurface = Platform.OS === 'android' && !Platform.isTV
  ? Animated.createAnimatedComponent(requireNativeViewManager<WireProps & {
    onFoldProgress?: (event: { nativeEvent: { progress: number } }) => void;
  }>('VelaGuide', 'VelaGuideTouchView')) : undefined;
const AppleSurface = Platform.OS === 'ios'
  ? requireNativeViewManager<WireProps>('VelaGuide', 'VelaGuideCollectionView') : undefined;

function colours(palette: Record<string, string>) {
  return Object.fromEntries(Object.entries(palette).map(([key, value]) => [key, processColor(value)]));
}

function drawings(data: NativeGuideProps['data']) {
  return data.drawings.map(drawing => ({ ...drawing, colours: colours(drawing.colours),
    cells: drawing.cells.map(cell => ({ ...cell, tone: processColor(cell.tone || 'transparent') })),
  }));
}

const AndroidGuide = AndroidSurface && Object.assign(memo(function AndroidGuide(props: NativeGuideProps) {
  const lineup = useMemo(() => JSON.stringify(props.channels), [props.channels]);
  const data = useMemo(() => JSON.stringify({ ...props.data, chrome: colours(props.data.chrome), drawings: drawings(props.data),
    android: props.data.android && { ...props.data.android, colours: colours(props.data.android.colours) },
  }), [props.data]);
  const { channels: _channels, ...surface } = props;
  return createElement(AndroidSurface, { ...surface, lineup, data });
}), { selfDrawn: true });

let nextLineup = 0;
let nextData = 0;
const AndroidTouchGuide = AndroidTouchSurface && Object.assign(memo(function AndroidTouchGuide(props: NativeGuideProps) {
  const { channels, foldProgress, ...surface } = props;
  const lineup = useMemo(() => {
    const generation = ++nextLineup;
    return { generation, json: JSON.stringify({ generation, channels }) };
  }, [channels]);
  const data = useMemo(() => JSON.stringify({ ...props.data, generation: ++nextData, lineup: lineup.generation,
    touch: props.data.touch && { ...props.data.touch, colours: colours(props.data.touch.colours) },
    android: props.data.android && { ...props.data.android, colours: colours(props.data.android.colours) },
    chrome: colours(props.data.chrome), drawings: drawings(props.data),
  }), [props.data, lineup.generation]);
  const fold = useEvent<{ progress: number }>(event => {
    'worklet';
    if (foldProgress) foldProgress.value = event.progress;
  }, ['onFoldProgress']);
  return createElement(AndroidTouchSurface, { ...surface, lineup: lineup.json, data, onFoldProgress: fold as never });
}), { selfDrawn: true, touch: true, nativeFold: true });

const AppleGuide = AppleSurface && Object.assign(memo(function AppleGuide(props: NativeGuideProps) {
  const lineup = useMemo(() => {
    const generation = ++nextLineup;
    return { generation, json: JSON.stringify({ generation, channels: props.channels }) };
  }, [props.channels]);
  const data = useMemo(() => JSON.stringify({ ...props.data, generation: ++nextData, lineup: lineup.generation,
    touch: props.data.touch && { ...props.data.touch, colours: colours(props.data.touch.colours) },
    chrome: colours(props.data.chrome), drawings: drawings(props.data),
  }), [props.data, lineup.generation]);
  const { channels: _channels, ...surface } = props;
  return createElement(AppleSurface, { ...surface, lineup: lineup.json, data });
}), { touch: !Platform.isTV });

export const GuideSurface: NativeGuideSurface | undefined = AndroidGuide ?? AndroidTouchGuide ?? AppleGuide;
