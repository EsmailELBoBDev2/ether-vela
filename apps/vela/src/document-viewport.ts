import { Platform } from 'react-native';
import { TV_INTERFACE_SCALES, tvPixelScale } from '@vela/skin/src/tv-pixel-scale';

/** Small's document scale on this host. Vega supplies its logical-canvas scale
 * through the host's Metro mapping of this module. */
export function documentPixelScale(width: number, height: number): number {
  // Installed webOS uses browser points. Retain its existing Small baseline.
  if (!Platform.isTV) return 1;
  return Platform.OS === 'android' ? tvPixelScale(width, height) : TV_INTERFACE_SCALES.small;
}
