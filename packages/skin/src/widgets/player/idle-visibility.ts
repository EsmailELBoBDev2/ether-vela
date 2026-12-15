import { useCallback, useEffect, useRef, useState } from 'react';

export const PLAYER_CHROME_IDLE_MS = 3500;
export const PLAYER_CHROME_TRANSITION_MS = 420;

export interface Idle {
  visible: boolean;
  /** Latest visibility for input arriving before React commits a hide or wake. */
  isShown(): boolean;
  /** Show the chrome and restart the idle clock. Return whether it was already visible. */
  wake(): boolean;
  /** Restart the idle clock while the chrome stands; a hidden chrome stays hidden. */
  stir(): void;
  hide(): void;
}

export function useIdleVisibility(hold: boolean, delay = PLAYER_CHROME_IDLE_MS): Idle {
  const [visible, setVisible] = useState(true);
  const held = useRef(hold);
  held.current = hold;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const shown = useRef(visible);
  const expire = useCallback(() => {
    if (held.current) return;
    shown.current = false;
    setVisible(false);
  }, []);

  const wake = useCallback(() => {
    const wasVisible = shown.current;
    shown.current = true;
    setVisible(true);
    clearTimeout(timer.current);
    if (!held.current) timer.current = setTimeout(expire, delay);
    return wasVisible;
  }, [delay, expire]);
  const hide = useCallback(() => { shown.current = false; setVisible(false); }, []);
  // Moving focus along the chrome keeps it up. Not once it is hiding: hiding moves focus itself,
  // and taking that for the viewer would bring the chrome straight back, again and again.
  const stir = useCallback(() => {
    if (shown.current) wake();
  }, [wake]);

  useEffect(() => {
    clearTimeout(timer.current);
    if (hold) {
      shown.current = true;
      setVisible(true);
      return;
    }
    timer.current = setTimeout(expire, delay);
    return () => clearTimeout(timer.current);
  }, [hold, delay, expire]);

  return { visible, isShown: () => shown.current, wake, stir, hide };
}
