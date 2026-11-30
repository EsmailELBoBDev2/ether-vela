import { expect, test } from 'bun:test';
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
