import type { ScrollViewProps } from 'react-native';

export type FocusAwareClipping = (neighbours: number) => Pick<ScrollViewProps, 'nativeID' | 'removeClippedSubviews'>;

/** Home retains its React shelves. A capable host can detach distant native shelves while
 * keeping the next focus destination in either direction available to its focus engine. */
export function homeViewportClipping(home: boolean, lite: boolean, host?: FocusAwareClipping) {
  return home && lite ? host?.(1) : undefined;
}
