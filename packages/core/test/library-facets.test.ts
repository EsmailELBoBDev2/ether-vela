import type { LibraryFacet } from '../src/wire';
import { afterEach, expect, test } from 'bun:test';
import { PlexAdapter } from '../src/adapter/plex';
import { JellyfinAdapter } from '../src/adapter/jellyfin';
import { SiloAdapter } from '../src/adapter/silo';
import { EtherAdapter } from '../src/adapter/ether';
import { FakeCredentials, restoreFetch, routeFetch, tokens, type Seen } from './helpers';

afterEach(restoreFetch);
const base = 'https://media.example';
const browse = { sorts: [{ id: 'year', directions: ['asc', 'desc'] }], defaultSort: 'year', defaultDirection: 'asc' };
const bookend = (year: number) => ({ kind: 'title', title: { year } });

test('Plex discovers section filters and combines their fastKey values with search and an inclusive year range', async () => {
  const section = '/library/sections/1';
  const calls = routeFetch({
    'GET /library/sections': { MediaContainer: { Directory: [{ key: 1, type: 'movie', title: 'Movies' }] } },
    [`GET ${section}/filters`]: { MediaContainer: { Directory: [
      ...['genre', 'decade', 'year', 'director', 'hdr', 'resolution', 'unwatched', 'favorite'].map(name => ({
        filter: name, key: `${section}/${name}`, title: name, filterType: ['hdr', 'unwatched', 'favorite'].includes(name) ? 'boolean' : 'string',
      })),
      { filter: 'foreign', key: 'https://unrelated.example/data', title: 'Foreign' },
    ] } },
    [`GET ${section}/genre`]: { MediaContainer: { Directory: [{ key: 'Drama', title: 'Drama', fastKey: `${section}/all?genre=Drama` }] } },
    [`GET ${section}/director`]: { MediaContainer: { Directory: [{ key: 42, title: 'Director', fastKey: `${section}/all?director=42` }] } },
    [`GET ${section}/all`]: { MediaContainer: { Metadata: [], size: 0, totalSize: 0 } },
  });
  const adapter = new PlexAdapter({ origin: base, credentials: new FakeCredentials(), clientIdentifier: 'client' });
  expect((await adapter.libraryFacets('1', 'genre', 'dram')).items[0]).toMatchObject({ id: 'Drama', label: 'Drama' });
  expect((await adapter.libraryFacets('1', 'director')).items[0]?.id).toBe('42');
  expect((await adapter.libraryFacets('1', 'hdr')).items[0]?.id).toBe('1');
  const page = await adapter.library('1', { query: 'Tears', played: false, favorite: true, facets: {
    genre: ['Drama', 'Comedy'], decade: ['2020'], yearRange: ['2020:2024'], director: ['42'], hdr: ['1'], recentlyAdded: ['30'],
  } });
  expect(page.library.browse.filters.facets?.map(facet => facet.id)).toEqual(
    ['genre', 'decade', 'year', 'director', 'hdr', 'resolution', 'yearRange', 'recentlyAdded']);
  expect(page.library.browse.filters).toMatchObject({ played: true, favorite: true });
  const params = calls.findLast(call => call.url.pathname.endsWith('/all'))!.url.searchParams;
  expect(Object.fromEntries(params)).toMatchObject({
    genre: 'Drama,Comedy', decade: '2020', title: 'Tears', 'year>': '2019', 'year<': '2025', director: '42', hdr: '1', 'addedAt>>': '-30d', unwatched: '1', favorite: '1',
  });
  await adapter.library('1', { played: true });
  expect(calls.at(-1)!.url.searchParams.get('unwatched')).toBe('0');
});

test('Jellyfin takes genre IDs from Filters2 and years and ratings from Filters', async () => {
  const calls = routeFetch({
    'GET /Users/viewer-1/Items/movies': { Id: 'movies', Name: 'Movies', CollectionType: 'movies' },
    'GET /Items/Filters': { Genres: ['Action'], Years: [1942, 2001, 2005, 2021], OfficialRatings: ['PG'] },
    'GET /Items/Filters2': { Genres: [{ Id: 'ce06903d834d2c3417e0889dd4049f3b', Name: 'Action' }], Tags: ['classic'] },
    'GET /Studios': { Items: [{ Id: 'studio-1', Name: 'Studio' }], TotalRecordCount: 1 },
    'GET /Persons': { Items: [{ Id: 'person-1', Name: 'Actor' }], TotalRecordCount: 1 },
    'GET /Users/viewer-1/Items': { Items: [], TotalRecordCount: 0 },
  });
  const adapter = new JellyfinAdapter(base, new FakeCredentials());
  const page = await adapter.library('movies', { query: 'hero', played: false, favorite: true, facets: {
    genre: ['id:ce06903d834d2c3417e0889dd4049f3b'], decade: ['2000'], yearRange: ['2003:2024'],
    contentRating: ['PG'], studio: ['studio-1'], person: ['person-1'], resolution: ['4k'], subtitles: ['true'],
  } });
  expect(page.library.browse.filters.facets?.map(facet => facet.id)).toContain('yearRange');
  expect(page.library.browse.filters).toMatchObject({ played: true, favorite: true });
  expect(page.library.browse.filters.facets?.map(facet => facet.id)).not.toContain('played');
  expect((await adapter.libraryFacets('movies', 'decade')).items.map(value => value.label)).toEqual(['2020s', '2000s', '1940s']);
  expect((await adapter.libraryFacets('movies', 'studio')).items).toEqual([{ id: 'studio-1', label: 'Studio' }]);
  expect((await adapter.libraryFacets('movies', 'person', 'act')).items).toEqual([{ id: 'person-1', label: 'Actor' }]);
  const params = calls.find(call => call.url.pathname === '/Users/viewer-1/Items')!.url.searchParams;
  expect(Object.fromEntries(params)).toMatchObject({
    ParentId: 'movies', GenreIds: 'ce06903d834d2c3417e0889dd4049f3b', Years: '2005', SearchTerm: 'hero', OfficialRatings: 'PG',
    StudioIds: 'studio-1', PersonIds: 'person-1', Is4K: 'true', HasSubtitles: 'true', IsPlayed: 'false', IsFavorite: 'true',
  });
  expect(await adapter.library('movies', { facets: { decade: ['1940'], yearRange: ['2000:2009'] } })).toMatchObject({ total: 0, items: [] });
  expect(calls.filter(call => call.url.pathname === '/Users/viewer-1/Items')).toHaveLength(1);
});

test('Emby can fall back to string genres from Filters', async () => {
  const calls = routeFetch({
    'GET /Users/viewer-1/Items/movies': { Id: 'movies', Name: 'Movies', CollectionType: 'movies' },
    'GET /System/Info/Public': { ServerName: 'Emby fixture' },
    'GET /Items/Filters': { Genres: ['Adventure', 'Drama'], Years: [1999] },
    'GET /Users/viewer-1/Items': { Items: [], TotalRecordCount: 0 },
  });
  const adapter = new JellyfinAdapter(base, new FakeCredentials());
  expect((await adapter.libraryFacets('movies', 'genre', 'adv')).items).toEqual([{ id: 'Adventure', label: 'Adventure' }]);
  const page = await adapter.library('movies', { query: 'Quest', facets: {
    genre: ['Adventure', 'Drama'], decade: ['1990'], resolution: ['hd'], dynamicRange: ['DolbyVision'],
  } });
  expect(page.library.browse.filters.facets?.map(facet => facet.id)).toContain('dynamicRange');
  expect(Object.fromEntries(calls.at(-1)!.url.searchParams)).toMatchObject({ Genres: 'Adventure|Drama', ExtendedVideoTypes: 'DolbyVision', Years: '1990,1991,1992,1993,1994,1995,1996,1997,1998,1999', IsHD: 'true', SearchTerm: 'Quest' });
});

test('Silo uses scope metadata and conjunctive groups with alternatives within a facet', async () => {
  const calls = routeFetch({
    'GET /api/v2/user/libraries': { items: [{ id: '1', type: 'movies', name: 'Movies' }] },
    'GET /api/v2/catalog/people': { items: [{ id: '7', name: 'Jane Doe' }] },
    'GET /api/v2/catalog/filters': { genres: ['Drama', 'Comedy'], countries: ['CA'], content_ratings: ['PG'], studios: ['Studio'],
      technical: { resolutions: ['2160p'] } },
    'GET /api/v2/catalog': (call: Seen) => ({ items: call.url.searchParams.get('sort') === 'year' ? [{ year: 1998 }] : call.url.searchParams.get('sort') === '-year' ? [{ year: 2021 }] : [], total: 0 }),
  });
  const adapter = new SiloAdapter(base, new FakeCredentials({ ...tokens(), viewer: { id: 'u1', name: 'Viewer', policyRevision: 'silo-profile' } }), () => {});
  const page = await adapter.library('1', { query: 'name', played: false, favorite: true, facets: {
    genre: ['Drama', 'Comedy'], decade: ['2020'], yearRange: ['2020:2024'], actor: ['Jane Doe'], dynamicRange: ['dolby_vision'], recentlyAdded: ['30'],
  } });
  const params = calls.find(call => call.url.searchParams.has('groups'))!.url.searchParams;
  expect(params.get('q')).toBe('name');
  expect(JSON.parse(params.get('groups')!)).toEqual([
    { match: 'any', rules: [{ field: 'genre', op: 'is', value: 'Drama' }, { field: 'genre', op: 'is', value: 'Comedy' }] },
    { match: 'any', rules: [{ field: 'decade', op: 'is', value: 2020 }] },
    { match: 'any', rules: [{ field: 'actor', op: 'is', value: 'Jane Doe' }] },
    { match: 'all', rules: [{ field: 'title', op: 'contains', value: 'name' }, { field: 'year', op: 'between', value: [2020, 2024] }, { field: 'dolby_vision', op: 'is', value: true },
      { field: 'added_at', op: 'in_last', value: '30d' }, { field: 'watched', op: 'is', value: false }, { field: 'favorited', op: 'is', value: true }] },
  ]);
  expect(page.library.browse.filters).toMatchObject({ played: true, favorite: true });
  expect(page.library.browse.filters.facets?.map(facet => facet.id)).not.toContain('watched');
  expect(page.library.browse.filters.facets?.map(facet => facet.id)).toContain('resolution');
  expect((await adapter.libraryFacets('1', 'decade')).items.map(value => value.label)).toEqual(['2020s', '2010s', '2000s', '1990s']);
  expect((await adapter.libraryFacets('1', 'actor', 'Ja Do')).items).toEqual([{ id: 'Jane Doe', label: 'Jane Doe' }]);
  expect((await adapter.libraryFacets('1', 'country')).items).toEqual([{ id: 'CA', label: 'CA' }]);
});

for (const [name, filters] of [
  ['an empty technical object', { genres: ['Drama'], studios: ['Studio'], technical: {} }],
  ['a technical object and a metadata field missing', { genres: ['Drama'], technical: {} }],
] as const) test(`Silo browses a library whose filters carry ${name}`, async () => {
  routeFetch({
    'GET /api/v2/user/libraries': { items: [{ id: '1', type: 'movies', name: 'Movies' }] },
    'GET /api/v2/catalog/filters': filters,
    'GET /api/v2/catalog': { items: [], total: 0 },
  });
  const adapter = new SiloAdapter(base, new FakeCredentials({ ...tokens(), viewer: { id: 'u1', name: 'Viewer', policyRevision: 'silo-profile' } }), () => {});
  const ids = (await adapter.library('1', {})).library.browse.filters.facets?.map(facet => facet.id);
  expect(ids).toContain('genre');
  expect(ids).not.toContain('resolution');
  expect(ids?.includes('studio')).toBe('studios' in filters);
  expect((await adapter.libraryFacets('1', 'resolution')).items).toEqual([]);
});

test('Ether can translate the shared range to native year buckets and keep other facet predicates', async () => {
  const library = { id: '1', kind: 'movies', name: 'Movies', artwork: [], browse: {
    ...browse, filters: { year: true, collectionId: true, genre: true, genres: ['Drama'] },
  } };
  const calls = routeFetch({
    'GET /vela/v0/libraries': { items: [library], continuation: 'exhausted' },
    'GET /vela/v0/libraries/1/items': ({ url }: Seen) => ({ library, sort: 'year', direction: 'asc', continuation: 'exhausted',
      items: url.searchParams.has('sort') ? [bookend(url.searchParams.get('direction') === 'asc' ? 1998 : 2025)] : [],
    }),
  });
  const adapter = new EtherAdapter(base, new FakeCredentials(), 'test');
  await adapter.libraries({});
  expect((await adapter.libraryFacets('1', 'decade')).items.at(0)?.id).toBe('2020');
  const contents = await adapter.library('1', { query: 'name', facets: { genre: ['Drama'], decade: ['2020'], yearRange: ['2020:2022'] } });
  expect(contents.library.browse.filters.facets?.map(facet => facet.id)).toContain('yearRange');
  const params = calls.at(-1)!.url.searchParams;
  expect(params.getAll('facet.year').sort()).toEqual(['2020', '2021', '2022']);
  expect(params.get('facet.genre')).toBe('Drama');
  expect(params.get('facet.decade')).toBe('2020');
  expect(params.get('query')).toBe('name');
});

test('Ether uses advertised 0.3.30 range, resolution and HDR values as-is', async () => {
  const facets: LibraryFacet[] = [
    { id: 'resolution', label: 'Resolution', type: 'enum', multi: true },
    { id: 'year', label: 'Year', type: 'int', multi: true },
    { id: 'yearRange', label: 'Year range', type: 'yearRange', multi: false },
    { id: 'hdr', label: 'HDR', type: 'enum', multi: true },
  ];
  const library = { id: '1', kind: 'movies', name: 'Movies', artwork: [], browse: {
    ...browse, filters: { year: true, collectionId: true, facets },
  } };
  const calls = routeFetch({
    'GET /vela/v0/libraries': { items: [library], continuation: 'exhausted' },
    'GET /vela/v0/libraries/1/items': { library, items: [], continuation: 'exhausted', sort: 'year', direction: 'asc' },
    'GET /vela/v0/libraries/1/facets/hdr': { items: [{ id: 'dolbyvision', label: 'Dolby Vision' }], continuation: 'exhausted' },
  });
  const adapter = new EtherAdapter(base, new FakeCredentials(), 'test');
  const result = await adapter.library('1', { facets: { yearRange: ['1990:1999'], resolution: ['1080'], hdr: ['dolbyvision'] } });
  const params = calls.find(call => call.url.searchParams.has('facet.yearRange'))!.url.searchParams;
  expect(params.getAll('facet.yearRange')).toEqual(['1990:1999']);
  expect(params.get('facet.resolution')).toBe('1080');
  expect(params.get('facet.hdr')).toBe('dolbyvision');
  expect(result.library.browse.filters.facets?.filter(facet => facet.id === 'yearRange')).toEqual([facets[2]]);
  expect((await adapter.libraryFacets('1', 'hdr')).items).toEqual([{ id: 'dolbyvision', label: 'Dolby Vision' }]);
});
