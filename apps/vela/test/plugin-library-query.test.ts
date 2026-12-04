import { expect, test } from 'bun:test';
import type { LibraryTab } from '@vela/protocol/types';
import { queryForLibraryTab } from '../src/browse/library-query';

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
