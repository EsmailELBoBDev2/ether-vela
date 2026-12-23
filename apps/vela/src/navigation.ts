// The shell's navigation (env.navigation): the server's libraries in the viewer's order without
// the ones they hid, with plugin screens in their library's slot or after Live TV. Guide-only servers get a Live TV
// destination in the same ordered list. Home leaves out the titles of the libraries they hid.
import { arrangeLibraries, homeHiddenLibraries, LIVE_TV_DESTINATION_ID, manageableLibraries, msg, shownHeroCards, viewerLibraryOrder, withoutHiddenLibraries, WATCHLIST_ID, watchlistVisible, type Card, type Destination, type HomeModel, type Row, type VelaState } from '@vela/core';
import { calendarOffered } from '@vela/core';
import { withScreens } from './plugin-screens';

/** Manage libraries is offered to a signed-in viewer with a viewer id, which their choices are kept
 * under: the serverSwitcher widget's entry and skins' own rows (env.canManageLibraries) read this.
 * Offline the session keeps its viewer id but offers neither. */
export function canManageLibraries(auth: Pick<VelaState['auth'], 'phase' | 'viewerId'>): boolean {
  return auth.phase === 'signed-in' && !!auth.viewerId;
}

export const CALENDAR_DESTINATION = '@vela/calendar';
export const WATCHLIST_DESTINATION = WATCHLIST_ID;

export function navigationOf(state: VelaState): Destination[] {
  const libraries = manageableLibraries(state);
  const navigation = arrangeLibraries(libraries, viewerLibraryOrder(state));
  const screens = state.home.value?.screens;
  const after = Math.min(2, navigation.length);
  const inserted: Destination[] = [];
  if (calendarOffered(state)) {
    inserted.push({ id: CALENDAR_DESTINATION, kind: 'calendar', name: msg('calendar.title'), dateDisplay: 'date', backdrop: '' });
  }
  if (watchlistVisible(state)) {
    inserted.push({ id: WATCHLIST_DESTINATION, kind: 'watchlist', name: msg('watchlist.title'), dateDisplay: 'year', backdrop: '' });
  }
  if (!inserted.length) return withScreens(navigation, screens, libraries);
  return withScreens([...navigation.slice(0, after), ...inserted, ...navigation.slice(after)], screens, libraries);
}

export function isLiveDestination(libraries: Destination[] | undefined, id: string): boolean {
  return id === LIVE_TV_DESTINATION_ID || libraries?.some(item => item.id === id && item.kind === 'live') === true;
}

/** Suppress episodes already represented in Continue Watching on this Home. */
function withoutContinuingEpisodes(rows: Row[]): Row[] {
  const episodes = new Set<string>();
  const shows = new Set<string>();
  for (const row of rows) {
    if (row.purpose !== 'continue') continue;
    for (const card of row.items) {
      if (card.kind !== 'episode') continue;
      episodes.add(card.id);
      if (card.showId) shows.add(card.showId);
    }
  }
  return rows.flatMap(row => {
    if (row.purpose !== 'nextUp') return [row];
    const items = row.items.filter(card => card.kind !== 'episode' || (!episodes.has(card.id) && !shows.has(card.showId)));
    if (!items.length) return [];
    return [items.length === row.items.length ? row : { ...row, items }];
  });
}

/** Home as the viewer sees it: without Live rows when Live TV is not shown, and without the titles
 * of the libraries they hid (`hidden`), in rows and heroes alike. A row left with none of its titles
 * goes, unless it has more: it stays, empty, with its See all, which reads on from where Home
 * stopped (Home reads it on a few pages by itself, no further). The store keeps every title, so
 * showing a library again brings its titles straight back. */
export function homeForNavigation(home: VelaState['home']['value'], showLive: boolean, hidden?: readonly string[], held?: string): VelaState['home']['value'] {
  if (!home) return home;
  const rows = withoutContinuingEpisodes(home.rows.flatMap(row => {
    if (!showLive && (row.purpose === 'live' || row.items.some(item => item.kind === 'channel'))) return [];
    const items = withoutHiddenLibraries(row.items, hidden);
    return items === row.items ? [row] : items.length || row.continuation === 'more' ? [{ ...row, items }] : [];
  }));
  const hero = shownHeroCards(home.hero, hidden, held);
  const heroActions = shownHeroActions(home, hero, hidden);
  if (hero === home.hero && heroActions === home.heroActions && rows.length === home.rows.length && rows.every((row, index) => row === home.rows[index])) return home;
  if (hero === home.hero) return { ...home, rows, heroActions };
  const shown = new Set(hero.map(item => item.id));
  return { ...home, rows, hero, heroActions, heroPreviewIds: home.heroPreviewIds.filter(id => shown.has(id)) };
}

/** The actions of the heroes shown (`hero`). While libraries are hidden, an action that plays
 * another title (a series' next episode) stays only when Home's rows show that title somewhere;
 * otherwise the hero offers its own details. The same list when none changes. */
function shownHeroActions(home: HomeModel, hero: Card[], hidden: readonly string[] | undefined): HomeModel['heroActions'] {
  const shown = hero === home.hero ? undefined : new Set(hero.map(item => item.id));
  const kept = shown ? home.heroActions.filter(action => shown.has(action.heroId)) : home.heroActions;
  if (!hidden?.length) return kept;
  const visible = new Set(home.rows.flatMap(row => withoutHiddenLibraries(row.items, hidden).map(card => card.id)));
  let changed = false;
  const actions = kept.map(action => {
    if (action.targetId === action.heroId || action.action === 'details' || visible.has(action.targetId)) return action;
    changed = true;
    return { ...action, action: 'details' as const, targetId: action.heroId, targetKind: hero.find(item => item.id === action.heroId)?.kind ?? '',
      actionLabel: msg('hero.action.details'), actionDetail: '', progress: 0 };
  });
  return changed ? actions : kept;
}

/** The heroes Home draws (env.home's): the hero rotation and the trailer previews count these.
 * `held`: the hero on show, kept while a late library ranks it below the slots (heroOnShow). */
export function shownHeroes(state: Pick<VelaState, 'auth' | 'home' | 'libraryOrders'>, held?: string): Card[] {
  return shownHeroCards(state.home.value?.hero ?? [], homeHiddenLibraries(state), held);
}

/** The index of the hero on show once the heroes shown change from `before` to `after`: the same
 * title wherever it is now (a library named late can place another title ahead of it), else the
 * first. The same index when the titles shown are the same. */
export function heroAfter(before: readonly string[], index: number, after: readonly string[]): number {
  const id = before[index % Math.max(1, before.length)];
  const at = id === undefined ? -1 : after.indexOf(id);
  return at >= 0 ? at : 0;
}

/** The heroes shown and the one on show once what Home shows changes from `before` (heroesOf: the
 * heroes shown, holding a given one). A hero on show that only ranks below the slots now (a library
 * named late placed a title ahead of it) is held there, the same title, until the rotation moves on;
 * one hidden or gone gives way to the first (heroAfter). */
export function heroOnShow(before: readonly string[], index: number, heroesOf: (held?: string) => readonly string[]): { ids: readonly string[]; index: number; held?: string } {
  const ids = heroesOf();
  const id = before[index % Math.max(1, before.length)];
  if (id !== undefined && !ids.includes(id)) {
    const holding = heroesOf(id);
    if (holding.includes(id)) return { ids: holding, index: holding.indexOf(id), held: id };
  }
  return { ids, index: heroAfter(before, index, ids) };
}

/** The row a See all page starts from. Opened from Home, Home's row as read, titles of hidden
 * libraries included: the page filters what it draws, so showing a library again finds every title
 * there. Opened anywhere else (a library's rows), the row as handed in, even when Home has a row
 * with the same id. */
export function rowAsRead(home: VelaState['home']['value'], row: Row, fromHome: boolean): Row {
  return fromHome ? home?.rows.find(item => item.id === row.id) ?? row : row;
}

/** homeForNavigation that gives back the same Home while the Home read, `showLive` and the hidden
 * libraries stay the same, so Home's rows are not drawn again for a hero turn, a preview or a flag. */
export function memoHomeForNavigation(): typeof homeForNavigation {
  let last: { home: VelaState['home']['value']; showLive: boolean; hidden: string; held?: string; value: VelaState['home']['value'] } | undefined;
  return (home, showLive, hidden, held) => {
    const key = (hidden ?? []).join('\n');
    if (last && last.home === home && last.showLive === showLive && last.hidden === key && last.held === held) return last.value;
    last = { home, showLive, hidden: key, held, value: homeForNavigation(home, showLive, hidden, held) };
    return last.value;
  };
}

/** A See all page's address. Opened from Home it says so (`from=home`), so the page, even reopened
 * from a saved link, leaves out what Home leaves out. */
export function rowLink(id: string, fromHome: boolean): string {
  return `/row/${encodeURIComponent(id)}${fromHome ? '?from=home' : ''}`;
}

/** A full-row page (See all) of a row opened from Home (`fromHome`), by the same rule as Home:
 * without the titles of the libraries the viewer hid, however far it was read, whether or not Home
 * has loaded or still draws the shelf. The page's cache holds the row as the server sent it, so
 * hiding or showing a library again applies to a page already read. A row opened anywhere else (a
 * library's own rows) stays whole. */
export function rowForNavigation(row: Row | undefined, fromHome: boolean, hidden?: readonly string[]): Row | undefined {
  if (!row || !fromHome) return row;
  const items = withoutHiddenLibraries(row.items, hidden);
  return items === row.items ? row : { ...row, items };
}

/** How many pages in a row a See all page reads on by itself while what it reads adds no title the
 * viewer sees (all from libraries they hid); after that it waits for scrolling again. */
export const HIDDEN_PAGES_READ_ON = 5;

/** Whether a See all page reads its next page straight away: the page it just read added no card
 * the viewer sees, there is more, and it has not yet read on HIDDEN_PAGES_READ_ON times. */
export function readOnPastHidden(shownBefore: number, row: Row | undefined, pages: number): boolean {
  return !!row && !!row.nextCursor && row.continuation !== 'exhausted' && row.items.length <= shownBefore && pages < HIDDEN_PAGES_READ_ON;
}
