import { useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { useVelaState } from '@vela/core/react';
import { readRecent, rememberSearch } from '@vela/skin/src/blocks/listen/search-results';
import { SearchHistory } from '@vela/skin/src/widgets/search/search-choices';
import { preferences } from './data/preferences';

export function SearchHistoryProvider({ children }: { children: ReactNode }) {
  if (Platform.OS !== 'android' || !Platform.isTV) return children;
  return <AndroidSearchHistory>{children}</AndroidSearchHistory>;
}

function AndroidSearchHistory({ children }: { children: ReactNode }) {
  const scope = useVelaState(state => JSON.stringify([state.servers.selectedId, state.auth.viewerId || state.auth.viewer]));
  const key = `search.recent.${scope}`;
  const [changed, setChanged] = useState<{ key: string; recent: string[] }>();
  const value = useMemo(() => ({
    recent: changed?.key === key ? changed.recent : readRecent(preferences.get(key)),
    remember(query: string) {
      if (!query.trim()) return;
      const recent = rememberSearch(readRecent(preferences.get(key)), query);
      preferences.set(key, JSON.stringify(recent));
      setChanged({ key, recent });
    },
  }), [changed, key]);
  return <SearchHistory.Provider value={value}>{children}</SearchHistory.Provider>;
}
