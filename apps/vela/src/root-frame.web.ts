import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { frameCoalescer } from './viewport-frame';
import { useWindowDimensions } from 'react-native';

// The web safe-area provider element can be content-sized. The app fills the browser window.
export const useRootFrame = useWindowDimensions;

/** Keep one publish per frame during continuous browser and desktop-window resize. */
export function useCommittedFrame<T>(sample: T): T {
  const [frame, setFrame] = useState(sample);
  const lastSample = useRef(sample);
  const coalescer = useMemo(() => frameCoalescer(requestAnimationFrame, cancelAnimationFrame, setFrame), []);
  useLayoutEffect(() => {
    if (Object.is(lastSample.current, sample)) return;
    lastSample.current = sample;
    coalescer.offer(sample);
  }, [sample, coalescer]);
  useLayoutEffect(() => () => coalescer.dispose(), [coalescer]);
  return frame;
}
