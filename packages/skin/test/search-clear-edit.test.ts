import { expect, test } from 'bun:test';
import { searchTextAfterClear } from '../src/widgets/search/clear-edit';

test('preserves successive keys that arrive before the focused input applies Clear', () => {
  expect(searchTextAfterClear({ native: 'Presto', query: '' }, 'PrestoS', { key: 'S', eventCount: 6 }, 7)).toBe('S');
  expect(searchTextAfterClear({ native: 'PrestoS', query: 'S' }, 'PrestoSh', { key: 'h', eventCount: 7 }, 8)).toBe('Sh');
  expect(searchTextAfterClear({ native: 'PrestoSh', query: 'Sh' }, 'Shr', { key: 'r', eventCount: 8 }, 9)).toBe('Shr');
});

test('preserves paste and replacements that start with the previous query', () => {
  const previous = { native: 'Shrek', query: '' };
  expect(searchTextAfterClear(previous, 'Shrek 2', undefined, 6)).toBe('Shrek 2');
  expect(searchTextAfterClear(previous, 'Shrek 2', { key: ' 2', eventCount: 4 }, 6)).toBe('Shrek 2');
  expect(searchTextAfterClear(previous, 'Presto', { key: 'Presto', eventCount: 5 }, 6)).toBe('Presto');
});
