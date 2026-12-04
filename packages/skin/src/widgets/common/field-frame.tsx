import type { ComponentProps } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useLook } from './look';

/** Paint the field surface around its editor, which remains the focus destination. */
export function FieldFrame({ focused, style, ...props }: ComponentProps<typeof View> & { focused: boolean }) {
  const look = useLook();
  return <Animated.View {...props} style={[style, focused && look.box({
    'border-color': '$ui.accent',
    'box-shadow': '0px 0px 0px 4px $ui.focusHalo',
  })]} />;
}
