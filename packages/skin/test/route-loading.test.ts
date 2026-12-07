import { expect, test } from 'bun:test';
import { routeLoading } from '../src/route-loading';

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
