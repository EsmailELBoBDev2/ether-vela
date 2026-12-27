import { useCallback, useContext, useMemo } from 'react';
import { StyleSheet } from 'react-native';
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

/** Keep the authored stylesheet at module scope. Recreate it only when the scale changes. */
export function useSheetStyles<T extends StyleSheet.NamedStyles<T>>(styles: T): T {
  const scale = useSheetScale();
  return useMemo(() => StyleSheet.create(scaleStyleSheet(styles, scale)), [styles, scale]);
}
