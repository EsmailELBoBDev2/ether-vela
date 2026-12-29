import { expect, test } from 'bun:test';
import { pageUndrawn, routeLoading } from '../src/route-loading';

test('Search renders independently of Home feed loading', () => {
  expect(routeLoading({ route: 'search', homeSlow: true })).toEqual({
    holdCover: false, showSlowHome: false,
  });
});

test('Home and libraries keep their loading surfaces', () => {
  expect(routeLoading({ route: 'home', homeSlow: true })).toEqual({
    holdCover: true, showSlowHome: true,
  });
  expect(routeLoading({ route: 'library', homeSlow: true })).toEqual({
    holdCover: true, showSlowHome: false,
  });
});

test('Home counts as undrawn until its content replaces the loading cover', () => {
  expect(pageUndrawn({ route: 'home', load: 'loading', homeSlow: false }, false)).toBe(true);
  expect(pageUndrawn({ route: 'home', load: 'ready', homeSlow: false }, true)).toBe(true);
  expect(pageUndrawn({ route: 'home', load: 'ready', homeSlow: false }, false)).toBe(false);
});

test('a slow or failed Home, a library being read and other pages never hold the opening ident', () => {
  expect(pageUndrawn({ route: 'home', load: 'loading', homeSlow: true }, false)).toBe(false);
  expect(pageUndrawn({ route: 'home', load: 'failed', homeSlow: false }, false)).toBe(false);
  expect(pageUndrawn({ route: 'library', load: 'loading', homeSlow: false }, false)).toBe(false);
  expect(pageUndrawn({ route: 'library', load: 'ready', homeSlow: false }, true)).toBe(true);
  expect(pageUndrawn({ route: 'search', load: 'loading', homeSlow: false }, false)).toBe(false);
});
