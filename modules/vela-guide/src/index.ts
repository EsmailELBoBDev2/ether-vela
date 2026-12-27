import { Platform, processColor } from 'react-native';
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
const NativeSurface = Platform.OS === 'ios'
  ? requireNativeViewManager<Omit<NativeGuideProps, 'channels' | 'data'> & { lineup: string; data: string }>('VelaGuide', 'VelaGuideCollectionView') : undefined;
let nextLineup = 0;
let nextData = 0;
export const GuideSurface: NativeGuideSurface | undefined = NativeSurface ? Object.assign(memo(function AppleGuide(props: NativeGuideProps) {
  const lineup = useMemo(() => {
    const generation = ++nextLineup;
    return { generation, json: JSON.stringify({ generation, channels: props.channels }) };
  }, [props.channels]);
  const data = useMemo(() => JSON.stringify({ ...props.data, generation: ++nextData, lineup: lineup.generation,
    touch: props.data.touch && { ...props.data.touch, colours: Object.fromEntries(Object.entries(props.data.touch.colours).map(([key, value]) => [key, processColor(value)])) }, chrome: Object.fromEntries(Object.entries(props.data.chrome).map(([key, value]) => [key, processColor(value)])), drawings: props.data.drawings.map(drawing => ({ ...drawing,
    colours: Object.fromEntries(Object.entries(drawing.colours).map(([key, value]) => [key, processColor(value)])),
    cells: drawing.cells.map(cell => ({ ...cell, tone: processColor(cell.tone || 'transparent') })),
  })) }), [props.data, lineup.generation]);
  const { channels: _channels, ...surface } = props;
  return createElement(NativeSurface, { ...surface, lineup: lineup.json, data });
}), { touch: !Platform.isTV }) : undefined;
