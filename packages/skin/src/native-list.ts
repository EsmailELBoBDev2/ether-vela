import { createContext, useContext, type ComponentType } from 'react';
import type { ViewProps } from 'react-native';

export interface ListRow {
  id: string;
  title: string;
  kind?: 'choice' | 'action' | 'channel' | 'track' | 'heading';
  detail?: string;
  extra?: string;
  leading?: string;
  trailing?: string;
  image?: string;
  checked?: boolean;
  marked?: boolean;
  disabled?: boolean;
  progress?: number;
  label?: string;
  testID?: string;
}

export interface ListLook {
  height: number;
  ink: string;
  secondary: string;
  accent: string;
  focus: string;
  focusInk?: string;
  focusEdge?: string;
  selected?: string;
  background?: string;
  separator?: string;
  imageBackground?: string;
  font?: string;
  titleSize: number;
  titleWeight?: string;
  detailSize?: number;
  padding?: number;
  gap?: number;
  radius?: number;
  inset?: number;
  imageWidth?: number;
  imageHeight?: number;
  imageRadius?: number;
  check?: 'leading' | 'trailing';
}

export interface ListWindow {
  first: number;
  last: number;
  offset: number;
  height: number;
}

export interface ListEvent {
  id: string;
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NativeListProps extends ViewProps {
  rows: readonly ListRow[];
  look: ListLook;
  selected?: string;
  autoFocus?: boolean;
  trap?: boolean;
  active?: boolean;
  still?: boolean;
  bottomPadding?: number;
  toTop?: number;
  onPick(event: ListEvent): void;
  onRowFocus?(event: ListEvent): void;
  onRowMenu?(event: ListEvent): void;
  onClose?(): void;
  onWindow?(window: ListWindow): void;
}

export const NativeListContext = createContext<ComponentType<NativeListProps> | undefined>(undefined);
export const useNativeList = () => useContext(NativeListContext);
