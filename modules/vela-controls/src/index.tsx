import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { forwardRef, useRef, type ComponentType, type RefAttributes } from 'react';
import { processColor, type View } from 'react-native';
import type { NativePlayerControlsProps } from '@vela/skin/src/widgets/player/native-controls-contract';

type WireProps = Omit<NativePlayerControlsProps, 'model'> & { payload: string };
const Surface = requireOptionalNativeModule('VelaControls')
  ? requireNativeViewManager<WireProps>('VelaControls') as ComponentType<WireProps & RefAttributes<View>> : undefined;

export const NativePlayerControls = Surface ? forwardRef<View, NativePlayerControlsProps>(
  function NativePlayerControls({ model, ...props }, ref) {
    const previous = useRef({ body: '', generation: 0, payload: '' });
    const { strong, track, ink, secondary, accent, page, ...data } = model;
    const body = JSON.stringify({ ...data, strong: processColor(strong), track: processColor(track),
      ink: processColor(ink), secondary: processColor(secondary), accent: processColor(accent), page: processColor(page) });
    if (previous.current.body !== body) {
      const generation = previous.current.generation + 1;
      previous.current = { body, generation, payload: JSON.stringify({ generation, body }) };
    }
    return <Surface {...props} ref={ref} payload={previous.current.payload} />;
  },
) : undefined;
