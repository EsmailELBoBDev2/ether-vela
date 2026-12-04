import { useCallback, useEffect, useMemo, useState } from 'react';
import { useVela, useVelaState } from '@vela/core/react';
import type { LibraryFilters } from '@vela/core';
import type { SkinHost } from '@vela/skin';
import { useSectionFocus } from '../section-focus';
import { useLibraryPage } from './library-page';
import { filtersToRestore, libraryRemember, queryOf, type LibraryParams } from './library-query';
import { libraryHostBuilder } from './page-host';

/** Shared library view model and actions for experiences using the library scenes. A Watch or
 * Read library keeps the tab, sort and filters its viewer picks, weighed against the library's opening. */
export function useLibraryRoutePage(id: string, params: LibraryParams) {
  const { sort, dir, kind, genre, year, played, fav, collectionId, query: search, facets, start, savedFilters, view, facetTitle } = params;
  const routeQuery = useMemo(
    () => queryOf({ sort, dir, kind, genre, year, played, fav, collectionId, query: search, facets, start }),
    [sort, dir, kind, genre, year, played, fav, collectionId, search, facets, start],
  );
  const saved = useMemo(() => filtersToRestore({ savedFilters, facetTitle, kind, genre, year, played, fav, facets, collectionId, query: search, start }),
    [savedFilters, facetTitle, kind, genre, year, played, fav, facets, collectionId, search, start]);
  const store = useVela();
  const destination = useVelaState(state => state.libraries.value?.find(item => item.id === id));
  const revision = useVelaState(state => state.auth.revision);
  const favoritesAllowed = useVelaState(state => state.ownerFeatures.favoritesAllowed);
  const restore = useMemo(() => saved ? { id, view, saved } : undefined, [id, view, saved, revision, favoritesAllowed]);
  const focused = useSectionFocus() ?? true;
  const [resolved, setResolved] = useState<{ request: typeof restore; filters: LibraryFilters }>();
  useEffect(() => {
    if (!restore || !focused) return;
    const leave = new AbortController();
    void store.catalogue.restoreLibraryFilters(restore.id, restore.saved, restore.view, leave.signal)
      .catch(() => ({})).then(filters => {
        if (!leave.signal.aborted) setResolved({ request: restore, filters });
      });
    return () => leave.abort();
  }, [store, restore, focused]);
  const restored = restore && resolved?.request === restore ? resolved.filters : undefined;
  const query = useMemo(() => restored ? { ...routeQuery, ...restored } : routeQuery, [routeQuery, restored]);
  const library = useLibraryPage(id, query, view, facetTitle, !!restore && !restored);
  const remember = useMemo(() => libraryRemember(store, id, destination), [store, id, destination]);
  const [build] = useState(libraryHostBuilder);
  return useCallback((host: SkinHost) => build(host, id, query, library, remember), [build, id, query, library, remember]);
}
