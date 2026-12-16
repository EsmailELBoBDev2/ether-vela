// Opens Search for a term the system delivered on Apple TV (system-search.ts holds the rules).
import { usePathname } from 'expo-router';
import { useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Vela as Store } from '@vela/core';
import { systemSearchRequests } from '@vela/search-native';
import { LaunchInteractive } from '@vela/skin/src/launch-signal';
import { router } from './router';
import { seedSearchField, systemSearch, type SearchGate } from './system-search';

export function SystemSearchOpener({ store, phase, viewerSettled, closeOverlays }: {
  store: Store;
  phase: SearchGate['phase'];
  viewerSettled: boolean;
  /** Menus and pickers over the page close for a remote term, as for remote Search on Android TV. */
  closeOverlays(): void;
}) {
  const pathname = usePathname();
  const interactive = useContext(LaunchInteractive);
  const [arrivals, setArrivals] = useState(0);
  const close = useRef(closeOverlays);
  close.current = closeOverlays;

  useEffect(() => {
    const arrived = () => setArrivals(count => count + 1);
    const take = () => {
      const term = systemSearchRequests?.take();
      if (term !== undefined) systemSearch.deliver(term, 'remote');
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
    const step = systemSearch.next({ phase, interactive, viewerSettled, pathname });
    if (!step || step === 'drop') return;
    const term = step.open;
    // A link leaves menus as links always have.
    if (step.source === 'remote') close.current();
    if (term) {
      store.search.submit(term);
      seedSearchField(term);
    }
    if (pathname !== '/search') router.navigate({ pathname: '/search', params: term ? { q: term } : {} });
  }, [arrivals, phase, interactive, viewerSettled, pathname, store]);
  return null;
}
