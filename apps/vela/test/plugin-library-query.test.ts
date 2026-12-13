import { expect, test } from 'bun:test';
import type { LibraryTab } from '@vela/protocol/types';
import { libraryAnswerQuery, libraryRequestKnown, queryForLibraryTab } from '../src/browse/library-query';

test('a normal level tab uses the query from the browse toolbar', () => {
  const tab = { id: 'episodes', label: 'Episodes', kind: 'library', level: 'episode', sort: 'title' } satisfies LibraryTab;
  const query = { query: 'meridian', start: 50 };
  expect(queryForLibraryTab(query, tab, 'unused')).toEqual({
    query: 'meridian', tab: 'episodes', sort: 'title', direction: undefined, start: undefined,
  });
  expect(queryForLibraryTab({}, tab, 'unused').query).toBeUndefined();
});

test('a Smart View only sends its own supported search', () => {
  const tab = { id: 'history', label: 'History', kind: 'view', search: true } satisfies LibraryTab;
  expect(queryForLibraryTab({ query: 'browse' }, tab, 'view').query).toBe('view');
  expect(queryForLibraryTab({ query: 'browse' }, { ...tab, search: false }, 'view').query).toBeUndefined();
  expect(queryForLibraryTab({ query: 'browse' }, tab, '').query).toBeUndefined();
});

test('a library answer is known by what was asked for, not by its window or by spaces around the search', () => {
  const asked = (query: Parameters<typeof libraryAnswerQuery>[1]) => libraryAnswerQuery('movies', query);
  const base = asked({ sort: 'title', played: false });
  // A letter jump's window, and the same search typed with spaces around it.
  expect(asked({ sort: 'title', played: false, start: 40 })).toBe(base);
  expect(asked({ query: ' night ' })).toBe(asked({ query: 'night' }));
  expect(asked({ query: '  ' })).toBe(asked({}));
  // Facets in another order or listed twice, and missing against undefined fields.
  expect(asked({ facets: { studio: ['North', 'East'], genre: ['Drama'] } })).toBe(asked({ facets: { genre: ['Drama'], studio: ['East', 'North', 'North'] } }));
  expect(asked({ sort: 'title', played: false, kind: undefined, collectionId: undefined })).toBe(base);
  // Another collection, leaving a collection, another sort or direction, another tab: another answer.
  expect(asked({ collectionId: 'c1' })).not.toBe(asked({ collectionId: 'c2' }));
  expect(asked({ collectionId: 'c1' })).not.toBe(asked({}));
  expect(asked({ sort: 'year', played: false })).not.toBe(base);
  expect(asked({ sort: 'title', direction: 'desc', played: false })).not.toBe(base);
  expect(asked({ tab: 'smart-list' })).not.toBe(asked({ tab: 'smart-timeline' }));
});

test('the library\'s own default sort, asked for by name, is the same request as leaving it out', () => {
  // As the library declares it (its destination's browse options), never as an answer echoes it.
  const browse: Parameters<typeof libraryAnswerQuery>[2] = { defaultSort: 'title', defaultDirection: 'asc', sorts: [{ id: 'title', directions: ['asc', 'desc'] }, { id: 'year', directions: ['desc', 'asc'] }] };
  const asked = (query: Parameters<typeof libraryAnswerQuery>[1]) => libraryAnswerQuery('movies', query, browse);
  // Choosing the selected Title, Ascending again on a grid opened without a sort.
  expect(asked({ sort: 'title', direction: 'asc' })).toBe(asked({}));
  expect(asked({ sort: 'title' })).toBe(asked({}));
  // A sort named without a direction takes that sort's first.
  expect(asked({ sort: 'year' })).toBe(asked({ sort: 'year', direction: 'desc' }));
  // A real change of sort or direction is still another request.
  expect(asked({ sort: 'year', direction: 'desc' })).not.toBe(asked({}));
  expect(asked({ direction: 'desc' })).not.toBe(asked({}));
  // Without declared options, only what was asked for counts.
  expect(libraryAnswerQuery('movies', { sort: 'title' })).not.toBe(libraryAnswerQuery('movies', {}));
});

test('an empty facet list is no facet in the request key', () => {
  const asked = (query: Parameters<typeof libraryAnswerQuery>[1]) => libraryAnswerQuery('movies', query);
  expect(asked({ facets: { studio: [] } })).toBe(asked({}));
  expect(asked({ facets: {} })).toBe(asked({}));
  expect(asked({ facets: { studio: [], genre: ['Drama', 'Drama'] } })).toBe(asked({ facets: { genre: ['Drama'] } }));
  expect(asked({ facets: { studio: ['North'] } })).not.toBe(asked({}));
});

test('a request left to library defaults is named only once the library has declared them', () => {
  const browse: Parameters<typeof libraryRequestKnown>[1] = { defaultSort: 'title' };
  expect(libraryRequestKnown({}, browse)).toBe(true);
  expect(libraryRequestKnown({ sort: 'year', direction: 'desc' })).toBe(true);
  // Without the declaration, a sort or direction left out waits (an answer's echo is never used).
  expect(libraryRequestKnown({})).toBe(false);
  expect(libraryRequestKnown({ sort: 'year' })).toBe(false);
});
