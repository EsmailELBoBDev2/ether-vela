import { watchStateFacet } from '../../library-presentation';
import type { FacetValue, LibraryBrowseQuery, LibraryFacet } from '../../wire';
import { facetValue, yearRange } from '../library-facets';

interface Directory {
  filter?: string;
  filterType?: string;
  key?: string | number;
  fastKey?: string;
  title?: string;
  count?: number;
}

export interface PlexFacet {
  facet: LibraryFacet;
  path: string;
  boolean: boolean;
}

export const plexRecentlyAdded: LibraryFacet = { id: 'recentlyAdded', label: 'Recently added', type: 'enum', multi: false };
export const plexRecentValues = [facetValue('7', 'Last 7 days'), facetValue('30', 'Last 30 days'), facetValue('90', 'Last 90 days')];

export function plexFacets(sectionPath: string, directory: Directory[] = [], type?: number): PlexFacet[] {
  const seen = new Set<string>();
  return directory.flatMap(row => {
    const { filter: id, title: label } = row;
    if (!id || !/^[a-zA-Z][a-zA-Z0-9]*$/.test(id) || !label || !row.key || seen.has(id) || ['sort', 'type', 'title'].includes(id)) return [];
    const root = new URL(sectionPath + '/', 'http://plex.invalid');
    const url = new URL(String(row.key), root);
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return [];
    if (type !== undefined && !url.searchParams.has('type')) url.searchParams.set('type', String(type));
    const boolean = row.filterType === 'boolean';
    const facetType = boolean ? 'enum' : row.filterType === 'integer' ? 'int' : ['actor', 'director', 'writer'].includes(id) ? 'people' : 'strings';
    seen.add(id);
    return [{ facet: { id, label, type: facetType, multi: !boolean }, path: url.pathname + url.search, boolean }];
  });
}

export function plexFacetValues(facet: PlexFacet, directory: Directory[]): FacetValue[] {
  const values = directory.flatMap(row => {
    if (!row.title) return [];
    const id = (row.fastKey ? new URL(row.fastKey, 'http://plex.invalid').searchParams.get(facet.facet.id) : null)
      ?? (row.key == null ? '' : String(row.key));
    return id ? [{ id, label: row.title, count: row.count }] : [];
  });
  return [...new Map(values.map(value => [value.id, value])).values()];
}

export function plexWatchPredicate(definitions: PlexFacet[], kind: 'played' | 'favorite') {
  if (kind === 'played' && definitions.some(({ facet, boolean }) => boolean && facet.id === 'unwatched')) return 'unwatched';
  return definitions.find(({ facet, boolean }) => boolean && watchStateFacet(facet.id) === kind)?.facet.id;
}

export function plexFacetQuery(q: LibraryBrowseQuery, definitions: PlexFacet[]) {
  const params: Record<string, string | number | undefined> = {
    title: q.query?.trim() || undefined, genre: q.genre, year: q.year, collection: q.collectionId,
  };
  for (const { facet, boolean } of definitions) {
    const values = q.facets?.[facet.id];
    if (values?.length) params[facet.id] = boolean ? (values[0] === '1' ? 1 : 0) : values.join(',');
  }
  if (q.played !== undefined) {
    const field = plexWatchPredicate(definitions, 'played') ?? 'unwatched';
    const inverted = ['unwatched', 'unplayed', 'isunwatched', 'isunplayed'].includes(field.toLowerCase());
    params[field] = Number(inverted ? !q.played : q.played);
  }
  const favorite = plexWatchPredicate(definitions, 'favorite');
  if (favorite && q.favorite !== undefined) params[favorite] = Number(q.favorite);
  const range = yearRange(q.facets?.yearRange);
  if (range && definitions.some(({ facet }) => facet.id === 'year')) {
    // Plex's inclusive comparisons are represented by < and > with adjacent bounds.
    params['year>'] = range[0] - 1;
    params['year<'] = range[1] + 1;
  }
  const days = q.facets?.recentlyAdded?.[0];
  if (!definitions.some(({ facet }) => facet.id === plexRecentlyAdded.id) && plexRecentValues.some(value => value.id === days)) params['addedAt>>'] = `-${days}d`;
  return params;
}
