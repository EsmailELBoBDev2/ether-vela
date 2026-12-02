import type { FacetValue, LibraryBrowseQuery, LibraryFacet } from '../../wire';
import { facetValue, yearRange, yearRangeFacet } from '../library-facets';

export interface SiloFilters {
  genres: string[];
  content_ratings?: string[];
  studios?: string[];
  countries?: string[];
  technical?: { resolutions: string[] };
}

const metadata = [
  { id: 'genre', label: 'Genre', key: 'genres' },
  { id: 'content_rating', label: 'Content rating', key: 'content_ratings' },
  { id: 'studio', label: 'Studio', key: 'studios' },
  { id: 'country', label: 'Country', key: 'countries' },
] as const;
const hdrValues = [facetValue('hdr', 'HDR'), facetValue('dolby_vision', 'Dolby Vision')];
const recentValues = [facetValue('7', 'Last 7 days'), facetValue('30', 'Last 30 days'), facetValue('90', 'Last 90 days')];

export function siloFacets(data: SiloFilters): LibraryFacet[] {
  return [
    ...metadata.filter(({ key }) => data[key]?.length).map(({ id, label }) => ({ id, label, type: 'strings' as const, multi: true })),
    { id: 'year', label: 'Year', type: 'int', multi: true },
    { id: 'decade', label: 'Decade', type: 'int', multi: true },
    yearRangeFacet,
    ...(data.technical?.resolutions.length ? [{ id: 'resolution', label: 'Resolution', type: 'enum' as const, multi: true }] : []),
    { id: 'actor', label: 'Actor', type: 'people', multi: true },
    { id: 'director', label: 'Director', type: 'people', multi: true },
    { id: 'dynamicRange', label: 'Dynamic range', type: 'enum', multi: false },
    { id: 'watched', label: 'Watch status', type: 'enum', multi: false },
    { id: 'favorited', label: 'Favourites', type: 'enum', multi: false },
    { id: 'recentlyAdded', label: 'Recently added', type: 'enum', multi: false },
  ];
}

export function siloFacetValues(data: SiloFilters, field: string): FacetValue[] {
  const option = metadata.find(({ id }) => id === field);
  if (option) return (data[option.key] ?? []).map(value => facetValue(value));
  switch (field) {
    case 'resolution': return (data.technical?.resolutions ?? []).map(value => facetValue(value));
    case 'dynamicRange': return hdrValues;
    case 'watched': return [facetValue('false', 'Unwatched'), facetValue('true', 'Watched')];
    case 'favorited': return [facetValue('true', 'Favourites')];
    case 'recentlyAdded': return recentValues;
    default: return [];
  }
}

interface Rule { field: string; op: string; value: string | number | boolean | [number, number] }
interface Group { match: 'any' | 'all'; rules: Rule[] }

export function siloFacetGroups(q: LibraryBrowseQuery): Group[] {
  const facets = q.facets ?? {};
  const groups: Group[] = [];
  for (const field of [...metadata.map(option => option.id), 'resolution', 'year', 'decade', 'actor', 'director']) {
    const values = facets[field];
    if (values?.length) groups.push({ match: 'any', rules: values.map(value => ({
      field, op: 'is', value: field === 'year' || field === 'decade' ? Number(value) : value,
    })) });
  }
  const rules: Rule[] = [];
  if (q.query?.trim()) rules.push({ field: 'title', op: 'contains', value: q.query.trim() });
  const range = yearRange(facets.yearRange);
  if (range) rules.push({ field: 'year', op: 'between', value: range });
  const dynamicRange = facets.dynamicRange?.[0];
  if (hdrValues.some(value => value.id === dynamicRange) && dynamicRange) rules.push({ field: dynamicRange, op: 'is', value: true });
  const days = facets.recentlyAdded?.[0];
  if (recentValues.some(value => value.id === days)) rules.push({ field: 'added_at', op: 'in_last', value: `${days}d` });
  for (const [field, fallback] of [['watched', q.played], ['favorited', q.favorite]] as const) {
    const raw = facets[field]?.[0];
    const value = raw === 'true' ? true : raw === 'false' ? false : fallback;
    if (value !== undefined) rules.push({ field, op: 'is', value });
  }
  if (rules.length) groups.push({ match: 'all', rules });
  return groups;
}
