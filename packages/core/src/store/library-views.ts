// The tab, sort and filters each viewer last chose in each library, stored on this device and scoped to
// `(serverId, viewerId, libraryId)`, so the library opens on them again. Only what differs from
// the library's own opening is kept, so choosing that opening again clears the entry. Changes
// apply to the active server and viewer, and a removed server's entries are pruned.
import type * as V from '../wire';
import type { LibraryQuery } from './catalogue';
import type { Session } from './session';
import type { StateBox } from './state';
import type { VelaState } from './index';

/** Browse selections shared by the library's tabs. Search, paging and collection links are transient. */
export type LibraryFilters = Pick<LibraryQuery, 'kind' | 'genre' | 'year' | 'played' | 'favorite' | 'facets'>;

/** A library's tab (its id, or a view name on a server without tabs), sort and filters. */
export interface LibraryViewChoice {
  view?: string;
  sort?: V.LibrarySort;
  direction?: V.SortDirection;
  filters?: LibraryFilters;
}

export type LibraryViewsState = Record<string, LibraryViewChoice>;

export const initialLibraryViews: LibraryViewsState = {};

/** Collision-free key for one `(serverId, viewerId, libraryId)`. */
export function libraryViewKey(serverId: string, viewerId: string, libraryId: string): string {
  return JSON.stringify([serverId, viewerId, libraryId]);
}

function parseLibraryViewKey(key: string): { serverId: string } | null {
  try {
    const parsed = JSON.parse(key);
    if (!Array.isArray(parsed) || parsed.length !== 3 || !parsed.every(part => typeof part === 'string' && part)) return null;
    return { serverId: parsed[0] as string };
  } catch {
    return null;
  }
}

const text = (value: unknown) => typeof value === 'string' && value ? value : undefined;
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** Pick and normalize only persistable filters, including when reading older or malformed storage. */
export function libraryFilters(value: unknown): LibraryFilters {
  const { kind, genre, year, played, favorite, facets } = object(value);
  const fields = Object.entries(object(facets)).sort(([a], [b]) => a.localeCompare(b)).flatMap(([field, raw]) => {
    if (!field || !Array.isArray(raw)) return [];
    const values = [...new Set(raw.filter((item): item is string => typeof item === 'string' && !!item))].sort();
    return values.length ? [[field, values] as const] : [];
  });
  return {
    ...(kind === 'movie' || kind === 'show' || kind === 'season' || kind === 'episode' ? { kind } : {}),
    ...(text(genre) ? { genre: text(genre) } : {}),
    ...(typeof year === 'number' && Number.isSafeInteger(year) && year > 0 ? { year } : {}),
    ...(typeof played === 'boolean' ? { played } : {}),
    ...(favorite === true ? { favorite } : {}),
    ...(fields.length ? { facets: Object.fromEntries(fields) } : {}),
  };
}

const sameFilters = (a?: LibraryFilters, b?: LibraryFilters) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});

const entry = (view: string | undefined, sort: V.LibrarySort | undefined, direction: V.SortDirection | undefined, filters?: LibraryFilters): LibraryViewChoice | undefined =>
  view || sort || filters ? { ...(view ? { view } : {}), ...(sort ? { sort, ...(direction ? { direction } : {}) } : {}), ...(filters ? { filters } : {}) } : undefined;

/** Keep the parts of a choice that differ from the library's opening. */
export function libraryViewChoice(choice: LibraryViewChoice, defaults: LibraryViewChoice): LibraryViewChoice | undefined {
  const view = choice.view !== defaults.view ? choice.view : undefined;
  const sorted = !!choice.sort && (choice.sort !== defaults.sort || (choice.direction ?? defaults.direction) !== defaults.direction);
  const filters = libraryFilters(choice.filters);
  return entry(view, sorted ? choice.sort : undefined, choice.direction,
    Object.keys(filters).length && !sameFilters(filters, libraryFilters(defaults.filters)) ? filters : undefined);
}

/** Drop every entry belonging to a removed server. */
export function removeServerLibraryViews(map: LibraryViewsState, serverId: string): LibraryViewsState {
  let changed = false;
  const next: LibraryViewsState = {};
  for (const [key, value] of Object.entries(map)) {
    const parsed = parseLibraryViewKey(key);
    if (!parsed || parsed.serverId === serverId) {
      changed = true;
      continue;
    }
    next[key] = value;
  }
  return changed ? next : map;
}

/** Read persisted entries defensively: malformed keys and entries are dropped. */
export function storedLibraryViews(value: unknown): LibraryViewsState {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: LibraryViewsState = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!parseLibraryViewKey(key) || !raw || typeof raw !== 'object') continue;
    const { view, sort, direction, filters } = object(raw);
    const parsed = libraryFilters(filters);
    const kept = entry(text(view), text(sort) as V.LibrarySort | undefined, direction === 'asc' || direction === 'desc' ? direction : undefined, Object.keys(parsed).length ? parsed : undefined);
    if (kept) result[key] = kept;
  }
  return result;
}

/** The active viewer's saved choice for a library on the active server, if they have one. */
export function viewerLibraryView(state: Pick<VelaState, 'auth' | 'libraryViews'>, libraryId: string): LibraryViewChoice | undefined {
  const { serverId, viewerId } = state.auth;
  return serverId && viewerId && libraryId ? state.libraryViews[libraryViewKey(serverId, viewerId, libraryId)] : undefined;
}

export class LibraryViews {
  constructor(
    private readonly box: StateBox<VelaState>,
    session: Session,
  ) {
    session.onForget(serverId => this.removeServer(serverId));
  }

  /** Hydrate stored entries once at launch, keeping any choice made before hydration. */
  load(stored: unknown): void {
    const loaded = storedLibraryViews(stored);
    this.box.update('libraryViews', current => ({ ...loaded, ...current }));
  }

  /** Take the stored entries as they are now, after another copy of the app (a second browser tab)
   * wrote them. */
  refresh(stored: unknown): void {
    const next = storedLibraryViews(stored);
    this.box.update('libraryViews', () => next);
  }

  /** Run with an entry's key before each change to it, so the change applies to the entry as
   * stored at that moment (a second browser tab may have changed it). */
  beforeChange?: (key: string) => void;

  /** Keep the fields the viewer changed for a library (those `change` names: the tab, sort and direction,
   * or filters), for the active viewer, leaving the others as held; a changed field equal to the
   * library's `defaults` (its first tab, its default sort and direction, and no filters) is cleared, and an entry
   * left with nothing is removed. */
  remember(libraryId: string, change: LibraryViewChoice, defaults: LibraryViewChoice): void {
    const { serverId, viewerId } = this.box.get().auth;
    if (!serverId || !viewerId || !libraryId) return;
    const key = libraryViewKey(serverId, viewerId, libraryId);
    this.beforeChange?.(key);
    const edited = libraryViewChoice(change, defaults) ?? {};
    const sorted = 'sort' in change || 'direction' in change;
    this.box.update('libraryViews', current => {
      const held = current[key];
      const next = entry('view' in change ? edited.view : held?.view, sorted ? edited.sort : held?.sort, sorted ? edited.direction : held?.direction,
        'filters' in change ? edited.filters : held?.filters);
      if (!next) {
        if (!held) return current;
        const { [key]: _removed, ...rest } = current;
        return rest;
      }
      const same = held && held.view === next.view && held.sort === next.sort && held.direction === next.direction && sameFilters(held.filters, next.filters);
      return same ? current : { ...current, [key]: next };
    });
  }

  /** Run with a removed server's id, before its held entries are dropped; one that throws keeps them,
   * and the removal stops. */
  serverRemoved?: (serverId: string) => void;

  removeServer(serverId: string): void {
    if (!serverId) return;
    this.serverRemoved?.(serverId);
    this.box.update('libraryViews', current => removeServerLibraryViews(current, serverId));
  }
}
