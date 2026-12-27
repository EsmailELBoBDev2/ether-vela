import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { forwardRef, useRef, type ComponentRef, type ComponentType, type RefAttributes } from 'react';
import { processColor, type View } from 'react-native';
import type { NativePlayerControlsProps } from '@vela/skin/src/widgets/player/native-controls-contract';

type WireProps = Omit<NativePlayerControlsProps, 'model'> & { payload: string };
type ViewHandle = ComponentRef<typeof View>;
const Surface = requireOptionalNativeModule('VelaControls')
  ? requireNativeViewManager<WireProps>('VelaControls', 'NativePlayerControls') as ComponentType<WireProps & RefAttributes<ViewHandle>> : undefined;

export const NativePlayerControls = Surface ? forwardRef<ViewHandle, NativePlayerControlsProps>(
  function NativePlayerControls({ model, ...props }, ref) {
    const previous = useRef({ body: '', generation: 0, payload: '' });
    const { strong, track, ink, secondary, accent, page, liveColor, halo, popover, segments, ...data } = model;
    const body = JSON.stringify({ ...data, strong: processColor(strong), track: processColor(track),
      ink: processColor(ink), secondary: processColor(secondary), accent: processColor(accent), page: processColor(page),
      liveColor: processColor(liveColor), halo: processColor(halo), popover: processColor(popover),
      segments: segments.map(([start, end, color]) => [start, end, processColor(color)]) });
    if (previous.current.body !== body) {
      const generation = previous.current.generation + 1;
      previous.current = { body, generation, payload: JSON.stringify({ generation, body }) };
    }
    return <Surface {...props} ref={ref} payload={previous.current.payload} />;
  },
) : undefined;

import type { ControlsButtonView, NativeControlsButtonProps } from '@vela/skin/src/widgets/player/native-controls-contract';

type ButtonWireProps = Omit<NativeControlsButtonProps, 'model'> & { payload: string };
type ButtonHandle = ViewHandle & { focusControl(): void };
const Button = Surface
  ? requireNativeViewManager<ButtonWireProps & RefAttributes<ButtonHandle>>('VelaControls', 'NativeControlsButton')
  : undefined;

export const NativeControlsButton: ControlsButtonView | undefined = Button
  ? forwardRef<ButtonHandle, NativeControlsButtonProps>(function NativeControlsButton({ model, ...props }, ref) {
    const { ink, accent, hover, ...data } = model;
    const body = JSON.stringify({ ...data, ink: processColor(ink), accent: processColor(accent), hover: processColor(hover) });
    const previous = useRef({ body: '', generation: 0, payload: '' });
    if (previous.current.body !== body) {
      const generation = previous.current.generation + 1;
      previous.current = { body, generation, payload: JSON.stringify({ generation, body }) };
    }
    return <Button {...props} ref={ref} payload={previous.current.payload} />;
  }) : undefined;

export const NativeControlsLayer = Surface
  ? requireNativeViewManager<import('@vela/skin/src/widgets/player/native-controls-contract').NativeControlsLayerProps>(
    'VelaControls', 'NativeControlsLayer')
  : undefined;
