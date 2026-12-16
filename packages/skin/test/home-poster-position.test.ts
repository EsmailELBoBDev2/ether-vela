import { expect, test } from 'bun:test';
import { homePosterPosition, samePosterPosition } from '../src/home-poster-position';

test('a poster outline follows the nested shelf without moving when the whole page scrolls', () => {
  const content = { x: 10, y: -400, width: 1200, height: 2100 };
  const poster = { x: 60, y: 200, width: 150, height: 225 };
  const first = homePosterPosition(poster, content);
  expect(first).toEqual({ x: 50, y: 600, width: 150, height: 225 });
  expect(samePosterPosition(first, homePosterPosition({ ...poster, y: 100 }, { ...content, y: -500 }))).toBe(true);
  expect(homePosterPosition({ ...poster, x: 27 }, content)?.x).toBe(17);
  expect(homePosterPosition({ ...poster, width: 0 }, content)).toBeNull();
});
