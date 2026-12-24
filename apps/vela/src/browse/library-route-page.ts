import { useCallback, useMemo, useState } from 'react';
import { useVela, useVelaState } from '@vela/core/react';
import type { SkinHost } from '@vela/skin';
import { useLibraryPage } from './library-page';
import { libraryRemember, libraryRouteQuery, type LibraryParams } from './library-query';
import { libraryHostBuilder } from './page-host';

/** Shared library view model and actions for experiences using the library scenes. A Watch or
 * Read library keeps the tab, sort and filters its viewer picks, weighed against the library's opening. */
export function useLibraryRoutePage(id: string, params: LibraryParams) {
  const { sort, dir, kind, availability, genre, year, played, fav, collectionId, query: search, facets, start, savedFilters, view, facetTitle } = params;
  const store = useVela();
  const destination = useVelaState(state => state.libraries.value?.find(item => item.id === id));
  const favoritesAllowed = useVelaState(state => state.ownerFeatures.favoritesAllowed);
  const { query, remembered } = useMemo(() => libraryRouteQuery(store.getState(), id,
    { sort, dir, kind, availability, genre, year, played, fav, collectionId, query: search, facets, start, savedFilters, view, facetTitle }),
  [store, id, destination, favoritesAllowed, sort, dir, kind, availability, genre, year, played, fav, collectionId, search, facets, start, savedFilters, view, facetTitle]);
  const library = useLibraryPage(id, query, view, facetTitle, remembered);
  const remember = useMemo(() => libraryRemember(store, id, destination), [store, id, destination]);
  const [build] = useState(libraryHostBuilder);
  return useCallback((host: SkinHost) => build(host, id, library.query, library, remember), [build, id, library, remember]);
}
