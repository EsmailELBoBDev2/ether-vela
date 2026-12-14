import { expect, test } from 'bun:test';
import { entersSectionBody } from '../src/section-navigation';

test('Down from a section tab or the overflow trigger enters the body', () => {
  expect(entersSectionBody('home', '')).toBe(true);
  expect(entersSectionBody('library', 'movies')).toBe(true);
  expect(entersSectionBody('live', '')).toBe(true);
  expect(entersSectionBody('only', 'more')).toBe(true);
});

test('header actions that open their own surface keep ordinary directional focus', () => {
  expect(entersSectionBody('search', '')).toBe(false);
  expect(entersSectionBody('toggle', 'menu')).toBe(false);
  expect(entersSectionBody('only', 'filters')).toBe(false);
  expect(entersSectionBody(undefined, '')).toBe(false);
});
