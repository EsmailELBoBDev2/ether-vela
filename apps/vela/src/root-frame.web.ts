import { useLayoutEffect, useMemo, useState } from 'react';
import { frameCoalescer } from './viewport-frame';
import { useWindowDimensions } from 'react-native';

// The web safe-area provider element can be content-sized. The app fills the browser window.
export const useRootFrame = useWindowDimensions;

/** Keep one publish per frame during continuous browser and desktop-window resize. */
export function useCommittedFrame<T>(sample: T): T {
  const [frame, setFrame] = useState(sample);
  const coalescer = useMemo(() => frameCoalescer(requestAnimationFrame, cancelAnimationFrame, setFrame), []);
  useLayoutEffect(() => { coalescer.offer(sample); }, [sample, coalescer]);
  useLayoutEffect(() => () => coalescer.dispose(), [coalescer]);
  return frame;
}
