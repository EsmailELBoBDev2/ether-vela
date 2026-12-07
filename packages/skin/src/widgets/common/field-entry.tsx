import type { ComponentProps } from 'react';
import { Pressable } from 'react-native';
import { fillFieldFrame } from './field-entry-layout';

/** A D-pad destination around a native editor. The frame, when present, owns the box. */
export function FieldEntry({ fill, style, ...props }: ComponentProps<typeof Pressable> & { fill?: boolean }) {
  return <Pressable focusable {...props} style={state => [
    fill && fillFieldFrame,
    typeof style === 'function' ? style(state) : style,
  ]} />;
}
