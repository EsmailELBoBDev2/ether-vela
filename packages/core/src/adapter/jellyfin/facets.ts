import type { FacetValue, LibraryBrowseQuery, LibraryFacet } from '../../wire';
import { decadeValues, facetValue, selectedYears, yearRange, yearRangeFacet } from '../library-facets';

export interface JellyfinFilters {
  Genres?: (string | { Id: string; Name: string })[];
  Years?: number[];
  OfficialRatings?: string[];
  Tags?: string[];
}

const genre = { id: 'genre', label: 'Genre', type: 'strings', multi: true } as const;
const year = { id: 'year', label: 'Year', type: 'int', multi: true } as const;
const decade = { id: 'decade', label: 'Decade', type: 'int', multi: true } as const;
const contentRating = { id: 'contentRating', label: 'Content rating', type: 'strings', multi: true } as const;
const tag = { id: 'tag', label: 'Tags', type: 'strings', multi: true } as const;
const resolution = { id: 'resolution', label: 'Resolution', type: 'enum', multi: false } as const;
const dynamicRange = { id: 'dynamicRange', label: 'Dynamic range', type: 'enum', multi: true } as const;
const hdrValues = [facetValue('Hdr10', 'HDR10'), facetValue('Hdr10Plus', 'HDR10+'),
  facetValue('HyperLogGamma', 'HLG'), facetValue('DolbyVision', 'Dolby Vision')];
const subtitles = { id: 'subtitles', label: 'Subtitles', type: 'enum', multi: false } as const;
const studio = { id: 'studio', label: 'Studio', type: 'strings', multi: true } as const;
const people = { id: 'person', label: 'People', type: 'people', multi: true } as const;
const played = { id: 'played', label: 'Watch status', type: 'enum', multi: false } as const;
const favorite = { id: 'favorite', label: 'Favourites', type: 'enum', multi: false } as const;

export interface JellyfinFacet { facet: LibraryFacet; values: FacetValue[] }

export function jellyfinFacets(data: JellyfinFilters, video: boolean, userState: boolean, emby = false): JellyfinFacet[] {
  const years = (data.Years ?? []).map(value => facetValue(value)).sort((a, b) => Number(b.id) - Number(a.id));
  const genres = (data.Genres ?? []).map(value => typeof value === 'string' ? facetValue(value) : facetValue('id:' + value.Id, value.Name));
  const options = (values: string[] = []) => values.map(value => facetValue(value));
  return [
    { facet: genre, values: genres }, { facet: decade, values: decadeValues(years) }, { facet: year, values: years },
    { facet: contentRating, values: options(data.OfficialRatings) }, { facet: tag, values: options(data.Tags) },
    ...(years.length ? [{ facet: yearRangeFacet, values: [] }] : []),
    ...(video ? [
      { facet: resolution, values: [...(emby ? [] : [facetValue('4k', '4K')]), facetValue('hd', 'HD'), facetValue('sd', 'SD')] },
      ...(emby ? [{ facet: dynamicRange, values: hdrValues }] : []),
      { facet: subtitles, values: [facetValue('true', 'Has subtitles'), facetValue('false', 'No subtitles')] },
      { facet: studio, values: [] }, { facet: people, values: [] },
    ] : []),
    ...(userState ? [
      { facet: played, values: [facetValue('false', 'Unwatched'), facetValue('true', 'Watched')] },
      { facet: favorite, values: [facetValue('true', 'Favourites')] },
    ] : []),
  ].filter(({ facet, values }) => values.length || [yearRangeFacet.id, studio.id, people.id].includes(facet.id));
}

export function jellyfinFacetQuery(q: LibraryBrowseQuery, availableYears?: number[], emby = false) {
  const facets = q.facets ?? {};
  const range = yearRange(facets.yearRange);
  const exact = facets.year?.length ? facets.year : q.year === undefined ? undefined : [String(q.year)];
  const years = selectedYears(exact ?? (range ? availableYears?.map(String) : undefined), facets.decade, range);
  const genreIds = facets.genre?.filter(value => value.startsWith('id:')).map(value => value.slice(3));
  const genres = facets.genre?.filter(value => !value.startsWith('id:'));
  const quality = facets.resolution?.[0];
  const separator = emby ? '|' : ',';
  const hdr = emby ? facets.dynamicRange?.filter(id => hdrValues.some(value => value.id === id)).join(',') || undefined : undefined;
  return {
    // An empty intersection must remain distinct from an unfiltered query.
    empty: years?.length === 0,
    params: {
      Genres: genres?.join(separator) || (!genreIds?.length ? q.genre : undefined), GenreIds: genreIds?.join(',') || undefined,
      Years: years?.join(','), OfficialRatings: facets.contentRating?.join(separator), Tags: facets.tag?.join(separator),
      StudioIds: facets.studio?.join(','), PersonIds: facets.person?.join(','),
      Is4K: !emby && quality === '4k' ? true : undefined,
      IsHD: quality === 'hd' ? true : quality === 'sd' ? false : undefined,
      MaxWidth: !emby && quality === 'sd' ? 1279 : undefined, ExtendedVideoTypes: hdr,
      HasSubtitles: facets.subtitles?.[0],
      IsPlayed: facets.played?.[0] ?? q.played, IsFavorite: facets.favorite?.[0] ?? q.favorite,
      SearchTerm: q.query?.trim() || undefined,
    },
  };
}
