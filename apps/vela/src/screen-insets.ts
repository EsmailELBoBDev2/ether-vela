import { useLayoutEffect, useMemo, useState } from 'react';
import { Dimensions, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { frameCoalescer } from './viewport-frame';
import { useRootFrame } from './root-frame';
import { televisionTopClearance, windowTopClearance } from './window-clearance';

export const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

/** The navigator pads ordinary content screens on Android. Sections render under the
 * status bar and use the same screen-space top inset as the shell. */
export const navigatorPadsSystemBars = Platform.OS === 'android' && !Platform.isTV;

export function useScreenInsets() {
  const insets = useSafeAreaInsets();
  // TVs let pictures reach the edge and give the controls their own safe area.
  return Platform.isTV ? NO_INSETS : insets;
}

export function useViewportFrame() {
  // The safe-area provider measures both values from the same view in one native event.
  const { width, height } = useRootFrame();
  const native = useSafeAreaInsets();
  const windowControls = Platform.OS === 'ios' && Platform.isPad && !Platform.isTV;
  const corners = useSafeAreaInsets(windowControls ? { cornerAdaptation: 'vertical' } : undefined);
  const safeArea = Platform.isTV ? NO_INSETS : native;
  const window = { width, height };
  const headerTop = windowControls
    ? windowTopClearance(window, Dimensions.get('screen'), native.top, corners.top)
    : Platform.isTV ? televisionTopClearance(native.top, window.height)
    : Platform.OS === 'web' ? 0 : native.top;
  const sample = useMemo(() => ({ width, height, safeArea, headerTop }), [width, height, safeArea, headerTop]);
  const [frame, setFrame] = useState(sample);
  const coalescer = useMemo(() => frameCoalescer(requestAnimationFrame, cancelAnimationFrame, setFrame), []);
  useLayoutEffect(() => { coalescer.offer(sample); }, [sample, coalescer]);
  useLayoutEffect(() => () => coalescer.dispose(), [coalescer]);
  return frame;
}
