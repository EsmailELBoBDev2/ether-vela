import { useCallback, useContext, useMemo } from 'react';
import { StyleSheet, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';
import { AppViewportContext, useOptionalHost } from './host';
import { scaleStyleSheet, sheetScale } from './tv-scale';

export function useSheetScale(): number {
  const host = useOptionalHost();
  const appViewport = useContext(AppViewportContext);
  const viewport = host?.viewport ?? appViewport;
  return viewport ? sheetScale(viewport.height, viewport.tvInterfaceSize) : 1;
}

/** Convert individual authored lengths without changing measured dimensions. */
export function useSheetLength(): (length: number) => number {
  const scale = useSheetScale();
  return useCallback(length => length * scale, [scale]);
}

// Spelled out: Fire TV's React Native types have no StyleSheet.NamedStyles.
type Sheet<T> = { [K in keyof T]: ViewStyle | TextStyle | ImageStyle };

/** Keep the authored stylesheet at module scope. Recreate it only when the scale changes. */
export function useSheetStyles<T extends Sheet<T>>(styles: T): T {
  const scale = useSheetScale();
  return useMemo(() => StyleSheet.create(scaleStyleSheet(styles, scale)), [styles, scale]);
}
