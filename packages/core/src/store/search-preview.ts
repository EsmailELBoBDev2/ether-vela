import type { Card } from '../models';
import { normalizeQuery } from './search-list';

export class SearchCache<T> {
  private readonly entries = new Map<string, T>();

  constructor(private readonly limit = 16) {}

  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) this.set(key, value);
    return value;
  }

  set(key: string, value: T): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    if (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value!);
  }

  clear(): void {
    this.entries.clear();
  }
}

export function narrowResults(previous: string, query: string, items: Card[]): Card[] {
  const prefix = normalizeQuery(previous);
  const text = normalizeQuery(query);
  if (!prefix || !text.startsWith(prefix)) return [];
  return items.filter(item => [item.name, item.media?.byline, item.showName]
    .some(label => label && normalizeQuery(label).includes(text)));
}

const key = (item: Card) => JSON.stringify([item.kind, item.id]);

/** Keep server-confirmed cards in their slots during refinement, updating only changed cards. */
export function reconcileResults(shown: Card[], incoming: Card[], append: boolean): Card[] {
  const before = new Map(shown.map(item => [key(item), item]));
  const after = new Map(incoming.map(item => {
    const previous = before.get(key(item));
    return [key(item), previous && JSON.stringify(previous) === JSON.stringify(item) ? previous : item];
  }));
  const items = append
    ? [...shown.map(item => after.get(key(item)) ?? item), ...[...after.values()].filter(item => !before.has(key(item)))]
    : [...after.values()];
  return items.length === shown.length && items.every((item, index) => item === shown[index]) ? shown : items;
}

export function retryDelay(retry?: { afterSeconds?: number }): number {
  const seconds = retry?.afterSeconds ?? 1;
  return Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : 1000;
}
