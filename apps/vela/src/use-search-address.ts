// The address carries the search text for sharing and for opening a new route visit.
// During a retained visit, the store owns the query even if Back restores an older URL.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import type { Vela as Store } from '@vela/core';
import { SEARCH_ADDRESS_DELAY_MS, openingSearchQuery, searchAddress } from './search-address';

const base = () => process.env.EXPO_BASE_URL ?? '';

export function readOpeningSearchQuery(routeQuery: string | string[] | undefined): string {
  const address = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location : undefined;
  return openingSearchQuery(routeQuery, address, base());
}

export function useSearchAddress(store: Store, query: string, pathname: string, signedIn: boolean): void {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !signedIn || pathname !== '/search') return;
    const timer = setTimeout(() => {
      const next = searchAddress(window.location, store.getState().search.query, base());
      if (next) window.history.replaceState(window.history.state, '', next);
    }, SEARCH_ADDRESS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [signedIn, store, query, pathname]);
}
