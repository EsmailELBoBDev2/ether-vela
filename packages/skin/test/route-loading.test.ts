import { expect, test } from 'bun:test';
import { routeLoading } from '../src/route-loading';

test.each(['loading', 'failed'] as const)('Home search omits the feed while it is %s', load => {
  expect(routeLoading({ route: 'home', load, homeSlow: true }, true)).toEqual({
    holdCover: false, showRoute: false, showSlowHome: false,
  });
});

test('Home search draws the ready feed layout without a retained Home cover', () => {
  expect(routeLoading({ route: 'home', load: 'ready', homeSlow: false }, true)).toEqual({
    holdCover: false, showRoute: true, showSlowHome: false,
  });
});

test('Home without a query and library routes keep their normal loading surfaces', () => {
  expect(routeLoading({ route: 'home', load: 'loading', homeSlow: true }, false)).toEqual({
    holdCover: true, showRoute: true, showSlowHome: true,
  });
  expect(routeLoading({ route: 'library', load: 'loading', homeSlow: true }, false)).toEqual({
    holdCover: true, showRoute: true, showSlowHome: false,
  });
});
