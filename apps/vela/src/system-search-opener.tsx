// Opens Search for a term the system delivered on Apple TV (system-search.ts holds the rules).
import { usePathname } from 'expo-router';
import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { Vela as Store } from '@vela/core';
import { systemSearchRequests } from '@vela/search-native';
import { LaunchInteractive } from '@vela/skin/src/launch-signal';
import { router } from './router';
import { currentWatchPlayback, seedSearchField, subscribeWatchPlayback, systemSearch, type SearchGate } from './system-search';

export function SystemSearchOpener({ store, phase, account, viewerSettled, closeOverlays }: {
  store: Store;
  phase: SearchGate['phase'];
  /** searchAccount(auth): a held term is dropped when it changes. */
  account: SearchGate['account'];
  viewerSettled: boolean;
  /** Menus and pickers over the page close, as for remote Search on Android TV. */
  closeOverlays(): void;
}) {
  const pathname = usePathname();
  const interactive = useContext(LaunchInteractive);
  const watchPlayback = useSyncExternalStore(subscribeWatchPlayback, currentWatchPlayback);
  const [arrivals, setArrivals] = useState(0);
  const close = useRef(closeOverlays);
  close.current = closeOverlays;

  useEffect(() => {
    const arrived = () => setArrivals(count => count + 1);
    const take = () => {
      const term = systemSearchRequests?.take();
      if (term !== undefined) systemSearch.deliver(term);
    };
    const stopQueue = systemSearch.subscribe(arrived);
    const stopNative = systemSearchRequests?.subscribe(take);
    // Delivered before React started (the intent launched the app), or a link read at launch.
    take();
    arrived();
    const state = AppState.addEventListener('change', next => {
      if (next === 'background') systemSearch.background();
    });
    return () => { stopQueue(); stopNative?.(); state.remove(); };
  }, []);

  useEffect(() => {
    const now = Date.now();
    const step = systemSearch.next({ phase, account, interactive, viewerSettled, pathname, watchPlayback, now });
    const until = systemSearch.heldUntil(now);
    if (until !== undefined) {
      // Held for a starting watch: look again when the hold runs out (the term is dropped then).
      const timer = setTimeout(() => setArrivals(count => count + 1), until - now);
      return () => clearTimeout(timer);
    }
    if (!step || step === 'drop') return;
    const term = step.open;
    close.current();
    if (term) {
      store.search.submit(term);
      seedSearchField(term);
    }
    if (pathname !== '/search') router.navigate({ pathname: '/search', params: term ? { q: term } : {} });
  }, [arrivals, phase, account, interactive, viewerSettled, pathname, watchPlayback, store]);
  return null;
}
