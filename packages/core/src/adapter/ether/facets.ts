import type { FacetValue, LibraryFacet } from '../../wire';
import { facetValue, yearRangeFacet } from '../library-facets';

const metadata: { facet: LibraryFacet; values: FacetValue[] }[] = [
  { facet: { id: 'genre', label: 'Genre', type: 'strings', multi: true }, values: [] },
  { facet: { id: 'decade', label: 'Decade', type: 'int', multi: true }, values: [] },
  { facet: { id: 'year', label: 'Year', type: 'int', multi: true }, values: [] },
  { facet: yearRangeFacet, values: [] },
  { facet: { id: 'resolution', label: 'Resolution', type: 'enum', multi: true },
    values: [facetValue('4k', '4K'), facetValue('1080p', '1080p HD'), facetValue('720p', '720p HD'), facetValue('sd', 'SD')] },
  { facet: { id: 'hdr', label: 'Dynamic range', type: 'enum', multi: true },
    values: [facetValue('dv', 'Dolby Vision'), facetValue('hdr10', 'HDR10'), facetValue('sdr', 'SDR')] },
  { facet: { id: 'addedMonth', label: 'Date added', type: 'date', multi: false }, values: [] },
];

export const etherCatalogueFacets = metadata.map(({ facet }) => facet);

export function etherCatalogueFacetValues(field: string, genres: string[]): FacetValue[] {
  if (field === 'genre') return genres.map(genre => facetValue(genre));
  if (field === 'addedMonth') {
    const now = new Date();
    const format = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return Array.from({ length: 12 }, (_, offset) => {
      const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
      return facetValue(month.toISOString().slice(0, 7), format.format(month));
    });
  }
  return metadata.find(({ facet }) => facet.id === field)?.values ?? [];
}
