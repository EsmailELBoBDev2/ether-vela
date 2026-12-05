import { expect, test } from 'bun:test';
import type { NavigationState } from 'expo-router';
import { focusedRouteKey, homeReset } from '../src/route-session';
import { routeOwner, scopedReturnTo } from '../src/return-to';

const alice = { serverId: 'ether', accountId: 'alice', viewerId: 'shared-profile' };
const href = '/library/movies?view=all';

test('restores a suspended route only to the same server, account and profile', () => {
  const owner = routeOwner(alice);
  expect(scopedReturnTo(href, 'ether', owner, alice)).toBe(href);
  expect(scopedReturnTo(href, 'ether', owner, { ...alice, serverId: 'jellyfin' })).toBe('/');
  expect(scopedReturnTo(href, 'ether', owner, { ...alice, accountId: 'bob' })).toBe('/');
  expect(scopedReturnTo(href, 'ether', owner, { ...alice, viewerId: 'kids' })).toBe('/');
});

test('a cold deep link is scoped to the server that prompted sign-in', () => {
  expect(scopedReturnTo('/title/42', 'ether', '', alice)).toBe('/title/42');
  expect(scopedReturnTo('/title/42', 'jellyfin', '', alice)).toBe('/');
  expect(scopedReturnTo('/title/42', undefined, undefined, alice)).toBe('/');
  expect(scopedReturnTo('//elsewhere.example', 'ether', '', alice)).toBe('/');
});

test('Home reset discards the nested library, title and authentication history together', () => {
  const stack = {
    key: 'app', stale: false, index: 2,
    routeNames: ['(sections)', 'title/[id]', '(auth)/sign-in'],
    routes: [
      { key: 'sections', name: '(sections)', state: { routes: [{ key: 'movies', name: 'library/[id]' }] } },
      { key: 'title', name: 'title/[id]', params: { id: 'old-title' } },
      { key: 'signin', name: '(auth)/sign-in' },
      { key: 'prefetched-title', name: 'title/[id]' },
    ],
    routeKeySeq: 6,
  } satisfies NavigationState;
  const root: NavigationState = {
    key: 'root', stale: false, index: 0, routeNames: ['__root'], routeKeySeq: 1,
    routes: [{ key: 'root-screen', name: '__root', state: stack }],
  };
  expect(focusedRouteKey(root)).toBe('signin');
  expect(homeReset(root, 8)).toEqual({
    type: 'RESET', target: 'app',
    payload: { ...stack, index: 0, routeKeySeq: 8, routes: [{ name: '(sections)' }] },
  });
});
