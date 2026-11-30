import { Dimensions, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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

export function useViewportInsets(window: { width: number; height: number }) {
  const native = useSafeAreaInsets();
  const windowControls = Platform.OS === 'ios' && Platform.isPad && !Platform.isTV;
  const corners = useSafeAreaInsets(windowControls ? { cornerAdaptation: 'vertical' } : undefined);
  const safeArea = Platform.isTV ? NO_INSETS : native;
  const headerTop = windowControls
    ? windowTopClearance(window, Dimensions.get('screen'), native.top, corners.top)
    : Platform.isTV ? televisionTopClearance(native.top, window.height)
    : Platform.OS === 'web' ? 0 : native.top;
  return { safeArea, headerTop };
}
