// Apple TV's in-app search from anywhere: the system hands the app a search term (a short press of
// the remote's Siri button shows a field for the app, held it takes dictation; the app's search
// intent delivers the term), and a `vela://search?q=` link carries one too. The term can come
// before React, sign-in or a chosen viewer: it waits here until the app can search, then opens
// Search with it for whichever viewer is active by then.
import type { AuthPhase } from '@vela/core';
import { allowsTvRemoteSearch } from './tv-remote-search-policy';

/** Routes a signed-out app shows: search waits until the viewer has left them signed in. */
const SIGNED_OUT_ROUTES = ['/sign-in', '/connect', '/sign-in-preview'];

/** What the app is doing when a waiting term is looked at again. */
export interface SearchGate {
  /** The session's phase (auth.phase). */
  phase: AuthPhase;
  /** The launch cover is gone and the screens take input. */
  interactive: boolean;
  /** A viewer is active and none is being chosen (viewerSettled). */
  viewerSettled: boolean;
  pathname: string;
}

/** Where a term came from: the system's in-app search (the remote's Siri button) or a search link. */
export type SearchSource = 'remote' | 'link';

export type SearchStep = { open: string; source: SearchSource } | 'drop';

/** Where choosing a viewer stands. */
export interface ViewerChoice {
  viewerId: string;
  /** "Who's watching?" is open, prompted or opened by the viewer. */
  pickerOpen: boolean;
  /** A server's own profile list (and its PIN). */
  profileList: boolean;
  plexSwitching: boolean;
  addingViewer: boolean;
  /** Just signed in: the group's profiles are being read to decide whether to offer "Who's watching?". */
  groupOfferPending: boolean;
  /** "Who's watching?" was offered after sign-in and has not opened yet. */
  groupOfferDue: boolean;
}

/** A term waits while any viewer choice is open or coming, so it is searched for the viewer chosen:
 * choosing another viewer resets the screens, which would close a Search opened before. (Remote
 * Search on Android TV closes a "Who's watching?" the viewer opened instead; its press comes after
 * the viewer has seen the picker, a delivered term may come before it opens.) */
export function viewerSettled(choice: ViewerChoice): boolean {
  return !!choice.viewerId && !choice.pickerOpen && !choice.profileList && !choice.plexSwitching
    && !choice.addingViewer && !choice.groupOfferPending && !choice.groupOfferDue;
}

export interface SystemSearch {
  /** A term arrived (the latest wins, with its source). Blank opens Search as it is. */
  deliver(term: string, source: SearchSource): void;
  /** The app went to the background: a term still waiting is dropped (sign-in left unfinished). */
  background(): void;
  /** What to do with the waiting term now, if anything; a step taken clears it. */
  next(gate: SearchGate): SearchStep | undefined;
  /** Called when a term arrives, so the app can look at it. */
  subscribe(listener: () => void): () => void;
}

export function createSystemSearch(): SystemSearch {
  let pending: { term: string; source: SearchSource } | undefined;
  const listeners = new Set<() => void>();
  return {
    deliver(term, source) {
      pending = { term: term.trim(), source };
      listeners.forEach(listener => listener());
    },
    background() {
      pending = undefined;
    },
    next(gate) {
      if (pending === undefined) return undefined;
      // A fullscreen player or interactive app keeps the remote, as remote Search on Android TV:
      // the term is not kept for later either, which would open Search when playback ends. A search
      // link still opens Search over the player, as links always have.
      if (pending.source === 'remote' && !allowsTvRemoteSearch(gate.pathname)) {
        pending = undefined;
        return 'drop';
      }
      if (gate.phase !== 'signed-in' || !gate.interactive || !gate.viewerSettled || SIGNED_OUT_ROUTES.includes(gate.pathname)) return undefined;
      const step = { open: pending.term, source: pending.source };
      pending = undefined;
      return step;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The app's one queue: the native intent's terms and search links both go here. */
export const systemSearch = createSystemSearch();

/** The search term a link carries (`vela://search?q=...`, `/search?q=...`): '' for a search link
 * without one, undefined for any other link. */
export function searchLinkTerm(link: string): string | undefined {
  const withoutScheme = link.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '/');
  const target = withoutScheme.split('#', 1)[0]!;
  const mark = target.indexOf('?');
  const path = mark < 0 ? target : target.slice(0, mark);
  if (path.replace(/\/+/g, '/').replace(/\/$/, '') !== '/search') return undefined;
  for (const pair of mark < 0 ? [] : target.slice(mark + 1).split('&')) {
    const equals = pair.indexOf('=');
    if ((equals < 0 ? pair : pair.slice(0, equals)) !== 'q') continue;
    const value = equals < 0 ? '' : pair.slice(equals + 1);
    try { return decodeURIComponent(value.replace(/\+/g, ' ')); } catch { return value; }
  }
  return '';
}

/** Text put into the search field from outside it, once per serial. */
export interface SearchSeed {
  text: string;
  serial: number;
}

let seed: SearchSeed = { text: '', serial: 0 };
const seedListeners = new Set<() => void>();

/** Show this text in an open search field (search already has it as its query). */
export function seedSearchField(text: string): void {
  seed = { text, serial: seed.serial + 1 };
  seedListeners.forEach(listener => listener());
}

export function currentSearchSeed(): SearchSeed {
  return seed;
}

export function subscribeSearchSeed(listener: () => void): () => void {
  seedListeners.add(listener);
  return () => { seedListeners.delete(listener); };
}

/** The seed the field takes: its opening query (serial 1), then each seed made after it opened. */
export function fieldSeed(opening: string, openedAt: number, latest: SearchSeed): SearchSeed {
  return latest.serial > openedAt ? { text: latest.text, serial: 1 + latest.serial - openedAt } : { text: opening, serial: 1 };
}
