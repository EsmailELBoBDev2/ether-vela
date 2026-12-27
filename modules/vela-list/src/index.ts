import { createElement, memo, useMemo, type ComponentType } from 'react';
import { I18nManager, Platform, processColor, useWindowDimensions, type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { ListEvent, ListWindow, NativeListProps } from '@vela/skin/src/native-list';

type ViewEvent<T> = (event: NativeSyntheticEvent<T>) => void;

interface WireProps extends ViewProps {
  data: string;
  palette: string;
  selected: string;
  autoFocus: boolean;
  trap: boolean;
  active: boolean;
  still: boolean;
  rtl: boolean;
  fontScale: number;
  bottomPadding: number;
  toTop: number;
  diagnostics: boolean;
  dismissible: boolean;
  hasRowMenu: boolean;
  onPick: ViewEvent<ListEvent>;
  onRowFocus?: ViewEvent<ListEvent>;
  onRowMenu?: ViewEvent<ListEvent>;
  onClose?: ViewEvent<unknown>;
  onWindow?: ViewEvent<ListWindow>;
}

const native = (Platform.OS === 'android' || Platform.OS === 'ios') && requireOptionalNativeModule('VelaList');
const Surface = native ? requireNativeViewManager<WireProps>('VelaList') : undefined;
const colours = ['ink', 'secondary', 'accent', 'focus', 'focusInk', 'focusEdge', 'selected', 'background', 'separator', 'imageBackground'] as const;
const diagnostics = process.env.EXPO_PUBLIC_VELA_GUIDE_DIAGNOSTICS === '1';
let generation = 0;

export const NativeList: ComponentType<NativeListProps> | undefined = Surface ? memo(function List({
  rows, look, selected = '', autoFocus = false, trap = autoFocus, active = true, still = false,
  bottomPadding = 0, toTop = 0, onPick, onRowMenu, onRowFocus, onClose, onWindow, ...view
}: NativeListProps) {
  const { fontScale } = useWindowDimensions();
  const data = useMemo(() => JSON.stringify({ generation: ++generation, rows }), [rows]);
  const palette = useMemo(() => {
    const paint: Record<string, unknown> = { ...look };
    for (const key of colours) if (look[key] !== undefined) paint[key] = processColor(look[key]);
    return JSON.stringify(paint);
  }, [look]);
  return createElement(Surface, {
    ...view, data, palette, selected, trap, active, still, autoFocus, bottomPadding, toTop,
    rtl: I18nManager.isRTL, fontScale, diagnostics, dismissible: !!onClose, hasRowMenu: !!onRowMenu,
    onPick: event => onPick(event.nativeEvent),
    onRowMenu: onRowMenu && (event => onRowMenu(event.nativeEvent)),
    onRowFocus: onRowFocus && (event => onRowFocus(event.nativeEvent)),
    onClose,
    onWindow: onWindow && (event => onWindow(event.nativeEvent)),
  });
}) : undefined;
