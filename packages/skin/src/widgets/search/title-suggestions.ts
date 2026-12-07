import type { EpisodeSpoilerSettings } from '@vela/core';
import { episodeSpoilerCard } from '../../episode-spoilers';
import type { SearchView } from './model';

/** Suggest names from the existing title response, only for the text currently in the editor. */
export function titleSuggestions(text: string, search?: SearchView, spoilers?: EpisodeSpoilerSettings): string[] {
  const query = text.trim().toLowerCase();
  if (!query || search?.query.trim().toLowerCase() !== query) return [];
  const cards = search.sections
    ? search.sections.flatMap(section => section.results.map(result => result.card))
    : search.titles.state === 'ready' && !search.byDescription ? search.titles.items : [];
  const names = new Map<string, string>();
  for (const card of cards) {
    const { name } = episodeSpoilerCard(card, spoilers);
    const key = name.trim().toLowerCase();
    if (key !== query && key.includes(query) && !names.has(key)) names.set(key, name);
    if (names.size === 4) break;
  }
  return [...names.values()];
}
