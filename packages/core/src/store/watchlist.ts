import type { Feature, WatchlistBootstrap, WatchlistQuery } from '../wire';
import type { VelaState } from './index';

export const WATCHLIST_ID = '@vela/watchlist';

export interface WatchlistState {
  /** Exact count when known; undefined with `any` until the first page or a local change says it. */
  count?: number;
  any?: boolean;
  /** Bumps when membership may have changed elsewhere, so an open page is read again. */
  revision: number;
}
export const initialWatchlist: WatchlistState = { revision: 0 };

export function offersWatchlist(kind: string, feature: Feature | undefined): boolean {
  return kind === 'ether' && feature?.available === true;
}

/** Normalize either bootstrap shape; an unreadable shape says nothing. */
export function watchlistBootstrap(value: WatchlistBootstrap | undefined): WatchlistState | undefined {
  if (!value || typeof value !== 'object') return undefined;
  if ('count' in value && typeof value.count === 'number' && Number.isFinite(value.count) && value.count >= 0) {
    return { count: Math.floor(value.count), revision: 0 };
  }
  if ('any' in value && typeof value.any === 'boolean') return { any: value.any, revision: 0 };
  return undefined;
}

export function watchlistAvailable(state: Pick<VelaState, 'auth' | 'ownerFeatures'>): boolean {
  return state.auth?.phase === 'signed-in'
    && offersWatchlist(state.auth.serverKind, { available: state.ownerFeatures?.watchlistAvailable === true });
}

/** Shown only when offered and the viewer has at least one title (an exact 0 hides it). */
export function watchlistVisible(state: Pick<VelaState, 'auth' | 'ownerFeatures' | 'watchlist'>): boolean {
  if (!watchlistAvailable(state)) return false;
  const w = state.watchlist;
  if (!w) return false;
  if (w.count !== undefined) return w.count > 0;
  return w.any === true;
}

/** Apply a local add/remove at once. Returns the previous state for undo on failure. */
export function adjustWatchlist(state: WatchlistState, watchlisted: boolean): WatchlistState {
  if (watchlisted) {
    return state.count !== undefined
      ? { ...state, count: state.count + 1, any: true }
      : { ...state, any: true };
  }
  return state.count !== undefined
    ? { ...state, count: Math.max(0, state.count - 1), any: state.count - 1 > 0 }
    : { ...state, any: false };
}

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
