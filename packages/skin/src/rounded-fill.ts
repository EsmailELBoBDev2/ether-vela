import type { ViewStyle } from 'react-native';

/** For paint-only corners, send the radius in the same update that adds the fill.
 * Fabric can flatten the unfilled view and mount it using just that update.
 */
export function roundedFill(radius: number, backgroundColor?: ViewStyle['backgroundColor']): ViewStyle {
  return {
    backgroundColor,
    borderRadius: backgroundColor == null || backgroundColor === 'transparent' ? undefined : radius,
  };
}
