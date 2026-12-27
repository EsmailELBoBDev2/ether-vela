import type { View, ViewProps } from 'react-native';

export interface ControlsTimeline {
  session: string;
  source: number;
  label: string;
  back: number;
  forward: number;
  marks: readonly number[];
  segments: readonly (readonly [number, number, string])[];
  live: boolean;
  liveLabel: string;
  liveColor: string;
  wallOffset: number;
  barThickness: number;
  focusThickness: number;
  halo: string;
  previewWidth: number;
  popover: string;
  font?: string;
  fontSize: number;
  trackHeight: number;
  labelHeight: number;
  thumbRadius: number;
  strong: string;
  track: string;
  ink: string;
  secondary: string;
  accent: string;
  page: string;
}

export interface NativePlayerControlsProps extends ViewProps {
  model: ControlsTimeline;
  enabled: boolean;
  preferred: boolean;
  diagnostics: boolean;
  nextUp?: number;
  preview?: string;
  onCommit(event: { nativeEvent: { seconds: number; session: string; source: number; handled: boolean } }): void;
  onPreview(event: { nativeEvent: { request: number; seconds?: number } }): void;
  onTimelineFocus(event: { nativeEvent: { focused: boolean } }): void;
}

export interface ControlsButtonLook {
  ink: string;
  accent: string;
  hover: string;
  radius: number;
  face: number;
  outlineWidth: number;
  outlineOffset: number;
  filled: boolean;
  selected: boolean;
  disabled: boolean;
  tv: boolean;
  still: boolean;
  label: string;
}

export interface NativeControlsButtonProps extends ViewProps {
  model: ControlsButtonLook;
  preferred: boolean;
  nextForward?: number;
  diagnostics: boolean;
  onControlFocus(event: { nativeEvent: { focused: boolean } }): void;
  onControlPress(event: { nativeEvent: { id: string } }): void;
}

export type ControlsButtonView = React.ComponentType<NativeControlsButtonProps &
  React.RefAttributes<React.ComponentRef<typeof View> & { focusControl(): void }>>;

export interface NativeControlsLayerProps extends ViewProps {
  shown: boolean;
  armed: boolean;
  still: boolean;
  diagnostics: boolean;
}
