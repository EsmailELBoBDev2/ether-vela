import { expect, test } from 'bun:test';
import { systemSearch } from '../src/widgets/search/system-search';

test('only system-focus TVs (tvOS) search on the system search screen', () => {
  expect(systemSearch('system')).toBe(true);
  expect(systemSearch('guided')).toBe(false);
  expect(systemSearch('none')).toBe(false);
});
