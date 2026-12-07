import { expect, test } from 'bun:test';
import { allowsTvRemoteSearch } from '../src/tv-remote-search-policy';

test('remote Search can open or refocus Search from browsing routes', () => {
  for (const pathname of ['/', '/library/movies', '/search', '/playlists', '/watchlist']) {
    expect(allowsTvRemoteSearch(pathname)).toBe(true);
  }
});

test('a fullscreen interactive app keeps control of the remote', () => {
  expect(allowsTvRemoteSearch('/play/app/counter')).toBe(false);
});

test('fullscreen players keep the remote and remain on their playback route', () => {
  for (const pathname of ['/watch/movie', '/disc/movie', '/multiview']) {
    expect(allowsTvRemoteSearch(pathname)).toBe(false);
  }
});
