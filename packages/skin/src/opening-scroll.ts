import type { Env } from './vocabulary';

/** Detail-like routes always begin at their top; ordinary routes retain their own scroll policy. */
export function opensAtTop(route: string): boolean {
  return route === 'title' || route === 'person' || route === 'screen';
}

/** Whether a route opening puts focus on its first action (route-focus.ts): always on a TV, and in
 * a browser for a page with an action at its top (a keyboard reaches its Resume at once). Native touch leaves focus to
 * the viewer: a phone given focus drew the focus ring on a game page's Watch chip and its row
 * scrolled to that chip, past the first. */
export function opensWithFocus(route: string, tv: boolean, os: string): boolean {
  return tv || (os === 'web' && (route === 'title' || route === 'screen'));
}

/** Keep native focus from pulling an opening detail page down during its entrance/focus settle. */
export function pinOpeningScroll(opened: number, now: number, viewerMoved: boolean, settleMs = 1400): boolean {
  return !viewerMoved && now - opened <= settleMs;
}

/** Whether a library route shows its status (the empty or failed state) for the answer it has settled on.
 * The route starts that state at its top: under a pinned toolbar nothing else scrolls back to it, and a
 * shrunken page's offset is only pulled back to its end, which natively can leave the top above the view.
 * The earlier answer, shown while the next is read, and a populated grid keep their place. */
export function libraryStatusShown(env: Pick<Env, 'route' | 'load' | 'library'>): boolean {
  if (env.route !== 'library') return false;
  if (env.load === 'failed') return true;
  const page = env.library;
  return env.load === 'ready' && !!page && (page.view ?? 'library') === 'library' && page.viewLoad === 'ready'
    && !page.loading && page.model?.items.length === 0;
}

/** The query a library route's answer is for, once that answer has settled: what the app asked for
 * (`queryKey`: sort, direction, filters, search, tab and collection as requested, never a server's
 * echo of them), the view and tab, and the tab's search and live filter. A further page, a letter
 * jump's window and a refresh keep it. Undefined while the answer is read (the earlier one shows then
 * under the new controls), and on Live until its own answer has come (`liveAnswered`). */
export function libraryAnswerKey(env: Pick<Env, 'route' | 'load' | 'library'>): string | undefined {
  const page = env.library;
  const model = page?.model;
  if (env.route !== 'library' || env.load !== 'ready' || !page || !model || page.loading || page.viewLoad !== 'ready' || page.liveAnswered === false) return undefined;
  // Without the app's own key, the answer's fields, written the same however an answer spells the
  // same query: a missing value as its empty one, facets by field with values sorted, empty ones left out.
  const asked = page.queryKey ?? (() => {
    const facets = Object.entries(model.facetFilters ?? {}).filter(([, values]) => values?.length)
      .sort(([a], [b]) => a.localeCompare(b)).map(([field, values]) => [field, [...new Set(values)].sort()]);
    return JSON.stringify([model.id, model.query?.trim() ?? '', model.sort ?? '', model.direction ?? '', model.kindFilter ?? '', model.genreFilter ?? '',
      model.playedFilter ?? '', !!model.favoriteFilter, model.yearFilter || 0, facets]);
  })();
  return JSON.stringify([asked, page.view ?? 'library', page.tabId ?? '', page.tabQuery?.trim() ?? '', page.liveFilter ?? '']);
}

/** What a library route last settled on: its query, whether its status was shown, and how many
 * times the viewer had chosen the request on show again (`topRequest`). */
export interface LibraryTopState { key?: string; status: boolean; ask?: number }

export function librarySettled(env: Pick<Env, 'route' | 'load' | 'library'>): LibraryTopState {
  return { key: libraryAnswerKey(env), status: libraryStatusShown(env), ask: env.library?.topRequest ?? 0 };
}

/** Whether a library route starts its results at the top now: once when the answer to a changed query
 * settles (a filter, sort, search, view or link changed in place), so the heading and the first titles
 * show together rather than an offset kept from a longer answer; and on the change into its empty or
 * failed state, which a refresh of the same query can bring too; and when the viewer chooses the request
 * on show again (a sort already in force), once its answer has settled. Focus moves, Back to the tab,
 * further pages, a letter jump and a refresh of the same query keep the offset; so does the first answer. */
export function libraryTop(was: LibraryTopState, now: LibraryTopState): { next: LibraryTopState; top: boolean } {
  const settled = now.key !== undefined;
  const changed = settled && was.key !== undefined && now.key !== was.key;
  const asked = settled && (now.ask ?? 0) !== (was.ask ?? 0);
  const top = changed || asked || (now.status && !was.status);
  // A request still waiting is spent by any start at the top (the failed state's too), never twice.
  return { next: { key: now.key ?? was.key, status: now.status, ask: settled || top ? now.ask : was.ask }, top };
}

/** Keys that scroll a page or move keyboard focus in a browser. */
const SCROLL_KEYS = new Set(['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End', ' ', 'Spacebar']);

/** Whether a browser event is the viewer moving the page: a wheel or trackpad, a touch, a press
 * (a scrollbar drag starts with one) or a scrolling key. The opening pin only corrects scrolls
 * nobody asked for (focus pulling Play toward the centre), never these. */
export function viewerScrollIntent(event: { type: string; key?: string }): boolean {
  switch (event.type) {
    case 'wheel': case 'touchstart': case 'touchmove': case 'pointerdown': case 'mousedown': return true;
    case 'keydown': return SCROLL_KEYS.has(event.key ?? '');
    default: return false;
  }
}

let lastViewerScroll = -Infinity;
let listening = false;

/** A route returning focus to a prior selection also restores its scroll position. */
export function noteRestoredScroll(): void {
  lastViewerScroll = Date.now();
}

/** Whether the viewer has moved the page since `time` (web: wheel, trackpad, touch, scrollbar,
 * scrolling keys; never elsewhere, where a drag reports itself). Listens from its first call. */
export function viewerScrolledSince(time: number): boolean {
  if (!listening && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    listening = true;
    const note = (event: Event) => { if (viewerScrollIntent(event as Event & { key?: string })) lastViewerScroll = Date.now(); };
    for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'mousedown', 'keydown']) {
      document.addEventListener(type, note, { capture: true, passive: true });
    }
  }
  return lastViewerScroll > time;
}
