import type { ViewProps } from 'react-native';

export interface ControlsTimeline {
  session: string;
  source: number;
  label: string;
  back: number;
  forward: number;
  marks: readonly number[];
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
  onTimelineFocus(event: { nativeEvent: { focused: boolean } }): void;
}
