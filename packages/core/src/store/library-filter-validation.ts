import type { FacetValue, LibraryBrowseOptions, Page } from '../wire';
import { watchStateFacet } from '../library-presentation';
import type { LibraryFilters } from './library-views';

/** Validate each selected value independently, so a deleted value does not clear its neighbours. */
export async function availableLibraryFilters(
  saved: LibraryFilters,
  offered: LibraryBrowseOptions['filters'],
  values: (field: string, cursor?: string) => Promise<Page<FacetValue>>,
  hasYear: (year: number) => Promise<boolean>,
  favoritesAllowed: boolean,
): Promise<LibraryFilters> {
  const fields = await Promise.all(Object.entries(saved.facets ?? {}).map(async ([field, selected]) => {
    const facet = offered.facets?.find(candidate => candidate.id === field);
    if (!facet || (!favoritesAllowed && watchStateFacet(field) === 'favorite')) return [field, []] as const;
    if (facet.type === 'yearRange') {
      // This is a user-entered interval, independent of the server's discrete value list.
      return [field, selected.slice(0, 1).filter(value => /^\d{4}:\d{4}$/.test(value) && value.slice(0, 4) !== '0000' && value.slice(0, 4) <= value.slice(5))] as const;
    }
    const remaining = new Set(selected);
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await values(field, cursor);
      for (const value of page.items) remaining.delete(value.id);
      cursor = page.nextCursor;
      if (!cursor || seen.has(cursor)) break;
      seen.add(cursor);
    } while (remaining.size);
    return [field, selected.filter(value => !remaining.has(value)).slice(0, facet.multi ? undefined : 1)] as const;
  }));
  const facets = Object.fromEntries(fields.filter(([, selected]) => selected.length));
  return {
    ...(saved.kind && offered.kind?.includes(saved.kind) ? { kind: saved.kind } : {}),
    ...(saved.genre && offered.genre && offered.genres?.includes(saved.genre) ? { genre: saved.genre } : {}),
    ...(saved.year && offered.year && await hasYear(saved.year) ? { year: saved.year } : {}),
    ...(saved.played !== undefined && offered.played ? { played: saved.played } : {}),
    ...(saved.favorite && offered.favorite && favoritesAllowed ? { favorite: true } : {}),
    ...(Object.keys(facets).length ? { facets } : {}),
  };
}
