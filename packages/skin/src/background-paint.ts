import type { ReactNode } from 'react';
import type { ViewStyle } from 'react-native';

/** Hosts that paint gradients as view layers provide this at bundle time. */
export function paintBackground(_backgroundImage: unknown, _style: ViewStyle): ReactNode {
  return null;
}
