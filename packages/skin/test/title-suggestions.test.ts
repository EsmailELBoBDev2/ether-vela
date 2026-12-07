import { expect, test } from 'bun:test';
import { storedPlayerSettings } from '@vela/core';
import type { Card } from '../src/vocabulary';
import type { SearchView } from '../src/widgets/search/model';
import { titleSuggestions } from '../src/widgets/search/title-suggestions';

const card = (name: string) => ({ name }) as Card;
const search = {
  query: 'big',
  titles: { state: 'ready', channels: [], programmes: [], items: ['Big', 'Big Buck Bunny', 'BIG BUCK BUNNY', 'Buck', 'The Big Race', 'Big Night', 'Big Fish', 'Big City'].map(card) },
  descriptive: { state: 'off', canRetry: false, items: [] },
  ai: { state: 'off', items: [] },
} satisfies SearchView;

test('suggests up to four distinct matching titles for the current query only', () => {
  expect(titleSuggestions(' BIG ', search)).toEqual(['Big Buck Bunny', 'The Big Race', 'Big Night', 'Big Fish']);
  expect(titleSuggestions('buck', search)).toEqual([]);
  expect(titleSuggestions('big', { ...search, byDescription: true })).toEqual([]);
});

test('suggestions use only the visible names of unwatched episodes', () => {
  const episode = { ...card('Pressure Drop'), kind: 'episode', episodeNumber: 3, played: false, progressSeconds: 0 };
  const results = { ...search, query: 'pressure', titles: { ...search.titles, items: [episode] } } satisfies SearchView;
  const settings = { ...storedPlayerSettings(null).episodeSpoilers, hideEpisodeNames: true };
  expect(titleSuggestions('pressure', results)).toEqual(['Pressure Drop']);
  expect(titleSuggestions('pressure', results, settings)).toEqual([]);
  expect(titleSuggestions('episode', { ...results, query: 'episode' }, settings)).toEqual(['Episode 3']);
  expect(titleSuggestions('pressure', {
    ...results, titles: { ...results.titles, items: [{ ...episode, played: true }] },
  }, settings)).toEqual(['Pressure Drop']);
});
