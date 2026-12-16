import { View } from 'react-native';
import type { NativeFocusOutlineProps } from '@vela/skin/src/tv-focus';

function Outline({ style, opacity, native }: NativeFocusOutlineProps) {
  // React supplies its normal paint. The native host can use these two values before it lands.
  return <View nativeID={`vela-focus-outline:${native.blurred}:${native.focused}`}
    pointerEvents="none" importantForAccessibility="no" style={[style, { opacity }]} />;
}

export const androidFocusOutline = {
  targetProps: { nativeID: 'vela-focus-outline-target' },
  Outline,
};
