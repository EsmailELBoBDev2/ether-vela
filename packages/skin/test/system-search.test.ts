import { expect, test } from 'bun:test';
import { openSystemSearch, systemSearch } from '../src/widgets/search/system-search';

test('only system-focus TVs (tvOS) search on the system search screen', () => {
  expect(systemSearch('system')).toBe(true);
  expect(systemSearch('guided')).toBe(false);
  expect(systemSearch('none')).toBe(false);
});

test('the system entry dispatches search without an initial query', () => {
  const dispatched: string[][] = [];
  openSystemSearch({ dispatch: (action, arg) => dispatched.push([action, arg]) });
  expect(dispatched).toEqual([['search', '']]);
});
