// The shell's navigation (env.navigation): the server's libraries in the viewer's order without
// the ones they hid, with plugin screens after Live TV. Guide-only servers get a Live TV
// destination in the same ordered list. Home leaves out the titles of the libraries they hid.
import { arrangeLibraries, LIVE_TV_DESTINATION_ID, manageableLibraries, shownHeroCards, viewerLibraryOrder, withoutHiddenLibraries, type Card, type Destination, type Row, type VelaState } from '@vela/core';
import { withScreens } from './plugin-screens';

/** Manage libraries is offered to a signed-in viewer with a viewer id, which their choices are kept
 * under: the serverSwitcher widget's entry and skins' own rows (env.canManageLibraries) read this.
 * Offline the session keeps its viewer id but offers neither. */
export function canManageLibraries(auth: Pick<VelaState['auth'], 'phase' | 'viewerId'>): boolean {
  return auth.phase === 'signed-in' && !!auth.viewerId;
}

export function navigationOf(state: VelaState): Destination[] {
  return withScreens(arrangeLibraries(manageableLibraries(state), viewerLibraryOrder(state)), state.home.value?.screens);
}

export function isLiveDestination(libraries: Destination[] | undefined, id: string): boolean {
  return id === LIVE_TV_DESTINATION_ID || libraries?.some(item => item.id === id && item.kind === 'live') === true;
}

/** Home as the viewer sees it: without Live rows when Live TV is not shown, and without the titles
 * of the libraries they hid (`hidden`), in rows and heroes alike. A row left with none of its titles
 * goes. The store keeps every title, so showing a library again brings its titles straight back. */
export function homeForNavigation(home: VelaState['home']['value'], showLive: boolean, hidden?: readonly string[]): VelaState['home']['value'] {
  if (!home) return home;
  const rows = home.rows.flatMap(row => {
    if (!showLive && (row.purpose === 'live' || row.items.some(item => item.kind === 'channel'))) return [];
    const items = withoutHiddenLibraries(row.items, hidden);
    return items === row.items ? [row] : items.length ? [{ ...row, items }] : [];
  });
  const hero = shownHeroCards(home.hero, hidden);
  if (hero === home.hero && rows.length === home.rows.length && rows.every((row, index) => row === home.rows[index])) return home;
  if (hero === home.hero) return { ...home, rows };
  const shown = new Set(hero.map(item => item.id));
  return { ...home, rows, hero, heroActions: home.heroActions.filter(action => shown.has(action.heroId)), heroPreviewIds: home.heroPreviewIds.filter(id => shown.has(id)) };
}

/** The heroes Home draws (env.home's): the hero rotation and the trailer previews count these. */
export function shownHeroes(state: Pick<VelaState, 'auth' | 'home' | 'libraryOrders'>): Card[] {
  return shownHeroCards(state.home.value?.hero ?? [], viewerLibraryOrder(state)?.hidden);
}

/** Reads on each Home shelf whose titles read so far are all in libraries the viewer hid but that
 * has more: homeForNavigation leaves it out, so nothing on screen pages it, and a title they see may
 * be on its next page. `read` is Home's own paging (which reads on past hidden pages a few times) and
 * gives back the shelf as it is after. A shelf is read once as Home read it: a read that fails leaves
 * it as it was and it waits for Home to be read again; one that adds only hidden titles is not read
 * on again in that Home load (nor while its read runs). Showing or hiding a library starts over. */
export function readOnHiddenShelves(): (home: VelaState['home']['value'], hidden: readonly string[] | undefined, read: (rowId: string) => Promise<Row | undefined>) => void {
  let key = '';
  let tried = new WeakSet<Row>();
  const reading = new Set<string>();
  return (home, hidden, read) => {
    const now = (hidden ?? []).join('\n');
    if (now !== key) { key = now; tried = new WeakSet(); }
    if (!home || !hidden?.length) return;
    const shelves = tried;
    for (const row of home.rows) {
      if (shelves.has(row) || reading.has(row.id) || !row.items.length || row.continuation !== 'more' || !row.nextCursor || withoutHiddenLibraries(row.items, hidden).length) continue;
      shelves.add(row);
      reading.add(row.id);
      void read(row.id).then(after => { if (after) shelves.add(after); }, () => {}).finally(() => reading.delete(row.id));
    }
  };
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
  let last: { home: VelaState['home']['value']; showLive: boolean; hidden: string; value: VelaState['home']['value'] } | undefined;
  return (home, showLive, hidden) => {
    const key = (hidden ?? []).join('\n');
    if (last && last.home === home && last.showLive === showLive && last.hidden === key) return last.value;
    last = { home, showLive, hidden: key, value: homeForNavigation(home, showLive, hidden) };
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
