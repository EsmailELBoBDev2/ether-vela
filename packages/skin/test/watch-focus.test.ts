import { expect, test } from 'bun:test';
import { matchesWatch, watchNeedsRestart } from '../src/widgets/player/watch-focus';

const film = { kind: 'title', id: 'film' } as const;
const trailer = { kind: 'extra', id: 'trailer' } as const;

test('returning to a retained watch restarts if other playback took its session', () => {
  expect(watchNeedsRestart(true, false, film, trailer)).toBe(false);
  expect(watchNeedsRestart(false, true, film, trailer)).toBe(true);
  expect(watchNeedsRestart(false, true, film, null)).toBe(true);
  expect(matchesWatch(trailer, film)).toBe(false);
});

test('returning from a person who opened no playback keeps the existing watch', () => {
  expect(watchNeedsRestart(false, true, film, { ...film, positionSeconds: 20 })).toBe(false);
  expect(watchNeedsRestart(true, true, film, null)).toBe(false);
  expect(matchesWatch(film, { kind: 'extra', id: film.id })).toBe(false);
});
