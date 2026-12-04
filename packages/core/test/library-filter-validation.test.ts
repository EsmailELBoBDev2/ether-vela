import { expect, test } from 'bun:test';
import { availableLibraryFilters } from '../src/store/library-filter-validation';

test('restoration drops unavailable fields and values, including retired kinds and scalar years', async () => {
  const requests: [string, string | undefined][] = [];
  const filters = await availableLibraryFilters({
    kind: 'show', genre: 'Retired', year: 1990, played: false, favorite: true,
    facets: { studio: ['current', 'later', 'removed'], retired: ['value'], range: ['2000:2010'] },
  }, {
    kind: ['movie'], genre: true, genres: ['Drama'], year: true, played: true, favorite: true,
    facets: [{ id: 'studio', label: 'Studio', type: 'enum', multi: true }, { id: 'range', label: 'Year range', type: 'yearRange', multi: false }],
  }, async (field, cursor) => {
    requests.push([field, cursor]);
    return cursor ? { items: [{ id: 'later', label: 'Later' }], continuation: 'exhausted' }
      : { items: [{ id: 'current', label: 'Current' }], nextCursor: 'next', continuation: 'more' };
  }, async year => {
    expect(year).toBe(1990);
    return false;
  }, false);
  expect(requests).toEqual([['studio', undefined], ['studio', 'next']]);
  expect(filters).toEqual({ played: false, facets: { studio: ['current', 'later'], range: ['2000:2010'] } });
});
