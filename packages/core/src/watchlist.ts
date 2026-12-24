import type { WatchlistQuery } from './wire';

/** The watchlist's id where a library's is expected. No slash: it is one segment of the page's address. */
export const WATCHLIST_ID = '@vela-watchlist';

/** The wire query for one page, with the contract's defaults (added, newest first). */
export function watchlistWireQuery(query: {
  cursor?: string; limit?: number; sort?: string; direction?: string; kind?: string; availability?: string;
}): WatchlistQuery {
  return {
    ...(query.cursor ? { cursor: query.cursor } : {}),
    ...(query.limit !== undefined ? { limit: query.limit } : {}),
    sort: query.sort === 'title' || query.sort === 'released' ? query.sort : 'added',
    direction: query.direction === 'asc' ? 'asc' : 'desc',
    ...(query.kind === 'movie' || query.kind === 'show' ? { kind: query.kind } : {}),
    ...(query.availability === 'available' || query.availability === 'waiting' ? { availability: query.availability } : {}),
  };
}
