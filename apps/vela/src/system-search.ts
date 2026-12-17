// Apple TV's in-app search from anywhere: the system hands the app a search term (a short press of
// the remote's Siri button shows a field for the app, held it takes dictation; the app's search
// intent delivers the term), and a `vela://search?q=` link carries one too. The term can come
// before React, sign-in or a chosen viewer: it waits here until the app can search, then opens
// Search with it for whichever viewer is active by then.
import type { AuthPhase } from '@vela/core';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';
import { belongs } from '@vela/skin/src/widgets/player/bar-facts';
import { START_WAIT_MS } from '@vela/skin/src/widgets/player/start-failure';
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
  /** The state the player of the watch in front last reported (its snapshot's `state`), undefined until it
   * reports one or with no watch in front. */
  watchPlayback?: string;
  /** The signed-in viewer (searchAccount): a term held for a settled viewer is dropped when this changes. */
  account?: string;
  /** Milliseconds on a steady clock (Date.now()). */
  now: number;
}

export type SearchStep = { open: string } | 'drop';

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

/** A watch still starting: Search waits for its playback to be playing or paused, so it never covers a start
 * (on Apple TV a covered player is stopped, and started again when the viewer comes back). Other players and
 * interactive apps report no start and are searched over at once. */
function watchStarting(gate: SearchGate): boolean {
  return gate.pathname.startsWith('/watch/') && gate.watchPlayback !== 'playing' && gate.watchPlayback !== 'paused';
}

/** Who a held term is for: the server, viewer and session revision (which moves on with every sign-in, sign-out
 * and server or viewer change) while signed in or offline; undefined signed out. */
export function searchAccount(auth: { phase: AuthPhase; revision: number; serverId: string; viewerId: string }): string | undefined {
  return (auth.phase === 'signed-in' || auth.phase === 'offline') && auth.viewerId
    ? `${auth.serverId}|${auth.viewerId}|${auth.revision}` : undefined;
}

/** The state a watch reports (SearchGate.watchPlayback): its player's, only while the snapshot belongs to the plan
 * in front, as the player's chrome shows it. A channel changed in place keeps the previous channel's snapshot until
 * the new one reports. */
export function watchPlaybackOf(snapshot: Snapshot | null | undefined, plan: PlaybackPlan | null | undefined): string | undefined {
  const own = snapshot ?? null;
  return belongs(own, plan ?? null) ? own.state : undefined;
}

export interface SystemSearch {
  /** A term arrived (the latest wins; over a player an empty one does not replace one with text). Blank opens
   * Search as it is, except over a player. */
  deliver(term: string): void;
  /** The app went to the background: a term still waiting is dropped (sign-in left unfinished). */
  background(): void;
  /** What to do with the waiting term now, if anything; a step taken clears it. */
  next(gate: SearchGate): SearchStep | undefined;
  /** While a term is held for a starting watch: when its hold ends (later than `now`) and it is dropped. */
  heldUntil(now: number): number | undefined;
  /** Called when a term arrives, so the app can look at it. */
  subscribe(listener: () => void): () => void;
}

export function createSystemSearch(): SystemSearch {
  let pending: string | undefined;
  /** The latest term with text since the last step: an empty one after it does not drop it over a player. */
  let text: string | undefined;
  /** When the term was first held for a starting watch (when it arrived, in practice). */
  let heldSince: number | undefined;
  /** The account (SearchGate.account) of the settled viewer the term was first looked at for. */
  let heldFor: string | undefined;
  const clear = () => { pending = text = heldSince = heldFor = undefined; };
  const listeners = new Set<() => void>();
  return {
    deliver(term) {
      pending = term.trim();
      // A newer term with text is held for its own time; an empty one changes nothing over a player.
      if (pending) { text = pending; heldSince = undefined; }
      listeners.forEach(listener => listener());
    },
    background() {
      clear();
    },
    next(gate) {
      if (pending === undefined) return undefined;
      // A term kept for a settled viewer is theirs: signing out, losing the session, or another server or viewer
      // drops it, so it never opens Search for whoever signs in next. A term that arrived before a viewer was
      // settled (at launch, signed out, while "Who's watching?" is up) is for the viewer then chosen.
      if (heldFor !== undefined && gate.account !== heldFor) { clear(); return 'drop'; }
      if (gate.phase === 'signed-in' && gate.viewerSettled && gate.account !== undefined) heldFor = gate.account;
      const player = !allowsTvRemoteSearch(gate.pathname);
      // Over a player or interactive app a term opens Search on top, as a search link always has, so
      // the viewer can search from inside a show. An empty one leaves the player alone and is not
      // kept for later. (Remote Search on Android TV is off over a player.)
      if (player && !pending) {
        pending = text;
        if (pending === undefined) { clear(); return 'drop'; }
      }
      // A watch still starting keeps the term until its playback is under way. If it ends first (a failure,
      // Back, an unavailable title), the term opens Search wherever the viewer is then. A term is held for up to
      // 15 s from when it arrives (START_WAIT_MS, the same length as the player's own start wait, not tied to the
      // player's start): then it is dropped. Search never covers a start in progress; a term that arrives late in
      // a start can still open once playback begins, after the player has shown its own message.
      if (player && watchStarting(gate)) {
        heldSince ??= gate.now;
        if (gate.now - heldSince < START_WAIT_MS) return undefined;
        clear();
        return 'drop';
      } else {
        heldSince = undefined;
      }
      if (gate.phase !== 'signed-in' || !gate.interactive || !gate.viewerSettled || SIGNED_OUT_ROUTES.includes(gate.pathname)) return undefined;
      const term = pending;
      clear();
      return { open: term };
    },
    heldUntil(now) {
      const until = pending === undefined || heldSince === undefined ? undefined : heldSince + START_WAIT_MS;
      return until !== undefined && until > now ? until : undefined;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

/** The app's one queue: the native intent's terms and search links both go here. */
export const systemSearch = createSystemSearch();

/** The watch in front and its player's last reported state (SearchGate.watchPlayback). */
let watchPlayback: { owner: object; state?: string } | undefined;
const watchPlaybackListeners = new Set<() => void>();

/** A focused watch reports its player's state; `end` when it leaves the front, for that watch only. */
export function reportWatchPlayback(owner: object, state: string | undefined, end = false): void {
  if (end && watchPlayback?.owner !== owner) return;
  watchPlayback = end ? undefined : { owner, state };
  watchPlaybackListeners.forEach(listener => listener());
}

export function currentWatchPlayback(): string | undefined {
  return watchPlayback?.state;
}

export function subscribeWatchPlayback(listener: () => void): () => void {
  watchPlaybackListeners.add(listener);
  return () => { watchPlaybackListeners.delete(listener); };
}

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
