import { useLayoutEffect, useRef } from 'react';
import type { SkinHost } from './host';

/** Publish the last observation while connected, even when reattaching at the same position. */
export function useObservedFlag(setFlag: SkinHost['setFlag'], flag: string, enabled: boolean) {
  const observed = useRef(false);
  const connected = useRef(false);
  useLayoutEffect(() => {
    if (!enabled) return;
    connected.current = true;
    if (observed.current) setFlag(flag, true);
    return () => {
      connected.current = false;
      if (observed.current) setFlag(flag, false);
    };
  }, [enabled, flag, setFlag]);

  return (on: boolean) => {
    if (!connected.current || observed.current === on) return;
    observed.current = on;
    setFlag(flag, on);
  };
}
