// The remote, for whichever controls hold focus on a TV: one subscription for the whole app
// (tv-key-relay.ts), instead of one per card that subscribed again on every redraw.
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Platform, TVEventHandler } from 'react-native';
import { tvKeyRelay, type TVKeyHandler } from './tv-key-relay';

export type { TVKey, TVKeyHandler } from './tv-key-relay';

const relay = tvKeyRelay();
let subscribed = false;

function subscribe(): void {
  if (subscribed || typeof TVEventHandler?.addListener !== 'function') return;
  subscribed = true;
  TVEventHandler.addListener(event => relay.dispatch(event));
}

/** The remote's presses while `active` (the control holds focus); `handler` may change every draw. */
export function useFocusedTVKeys(active: boolean, handler: TVKeyHandler): void {
  const latest = useRef(handler);
  latest.current = handler;
  const listening = Platform.isTV && active;
  useEffect(() => {
    if (!listening) return;
    subscribe();
    return relay.add(latest);
  }, [listening]);
}

/** Register from native focus events when the control's focus appearance lives on the UI thread. */
export function useTVKeyOwner(enabled: boolean, handler: TVKeyHandler): (focus: boolean) => void {
  const latest = useRef(handler);
  latest.current = handler;
  const owned = useRef(false);
  const remove = useRef<(() => void) | undefined>(undefined);
  const sync = useCallback(() => {
    if (!enabled || !owned.current || !Platform.isTV) {
      remove.current?.();
      remove.current = undefined;
    } else if (!remove.current) {
      subscribe();
      remove.current = relay.add(latest);
    }
  }, [enabled]);
  useLayoutEffect(() => {
    sync();
    return () => { remove.current?.(); remove.current = undefined; };
  }, [sync]);
  return useCallback(focus => { owned.current = focus; sync(); }, [sync]);
}
