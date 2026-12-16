import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { AppleTvSearch, appleTvSearch } from '../src/apple-tv-search';
import { DocumentScreen } from '../src/screen';
import { useVela } from '@vela/core/react';
import { PlaybackActivity } from '../src/playback-activity';
import { SurfaceToastLayer } from '../src/surfaces';
import { readOpeningSearchQuery } from '../src/use-search-address';

/** Shareable web search route; on Apple TV, the system search screen (apple-tv-search.tsx). */
export default function Search() {
  // Own the query for the whole route visit, including while its UI is suspended.
  const store = useVela();
  const { q } = useLocalSearchParams<{ q?: string | string[] }>();
  const [query] = useState(() => readOpeningSearchQuery(q));
  useEffect(() => {
    if (store.getState().search.query !== query) store.search.setQuery(query);
  }, [query, store]);
  useEffect(() => () => store.search.clear(), [store]);
  return <PlaybackActivity route="search">
    <SurfaceToastLayer>
      {appleTvSearch ? <AppleTvSearch opening={query} /> : <DocumentScreen route="search" entry="search" />}
    </SurfaceToastLayer>
  </PlaybackActivity>;
}
