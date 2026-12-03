import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useVela, useVelaState } from '@vela/core/react';

/** Revalidate when a surface showing Favorite or Playlist actions opens. */
export function useRefreshOwnerFeaturesOnOpen(surface: string | undefined): void {
  const store = useVela();
  const enabled = useVelaState(state => state.auth.phase === 'signed-in' && state.auth.serverKind === 'ether');
  useEffect(() => {
    if (surface && enabled && AppState.currentState === 'active') void store.refreshOwnerFeatures();
  }, [store, enabled, surface]);
}
