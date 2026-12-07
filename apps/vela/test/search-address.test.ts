import { expect, test } from 'bun:test';
import { openingSearchQuery, searchAddress } from '../src/search-address';

test('opening Search uses the shareable address for a fresh visit', () => {
  const address = { pathname: '/vela/search', search: '?q=The+Last+Observatory' };
  expect(openingSearchQuery('older router query', address, '/vela')).toBe('The Last Observatory');
  expect(openingSearchQuery('older router query', { ...address, search: '' }, '/vela')).toBe('');
});

test('opening Search falls back to the route when there is no search address', () => {
  expect(openingSearchQuery(['first', 'second'])).toBe('first');
  expect(openingSearchQuery('deep link', { pathname: '/vela/title/id', search: '?q=elsewhere' }, '/vela')).toBe('deep link');
  expect(openingSearchQuery(undefined)).toBe('');
});

test('a retained query can replace an older search address after Back', () => {
  const address = { pathname: '/vela/search', search: '?other=1', hash: '#results' };
  expect(searchAddress(address, 'retained query', '/vela')).toBe('/vela/search?other=1&q=retained+query#results');
  expect(searchAddress({ ...address, pathname: '/vela/watch/id' }, 'retained query', '/vela')).toBeUndefined();
});
