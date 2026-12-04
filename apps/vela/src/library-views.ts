// The tab, sort and filters each viewer last chose in each library belong to this device (core
// store/library-views.ts). Each library's entry is stored under its own key, so a save writes only
// that entry and can never erase another library's, whatever another browser tab writes meanwhile.
// The entries of the active viewer's libraries are read when that viewer or the library list
// changes and on the page's `storage` event when another tab writes, and a library's own entry again
// before each change to it (so the change applies to the entry as stored at that moment). Two tabs saving the same library at once:
// the later write wins that one entry. Storage reads and writes are synchronous (SecretStore:
// localStorage on the web). Forgetting a server gives it a new generation once its registry row is
// gone, which is part of every entry key written after it, so no entry stored before counts again,
// for any viewer, without having to find them all (a native store cannot list its keys); a removal
// that fails changes nothing, and a generation that cannot be stored stops the removal.
import { useEffect } from 'react';
import { libraryViewKey, type SecretStore, type Vela, type VelaState } from '@vela/core';
import { preferences } from './data/preferences';

// v3: one key per entry; an empty value is a cleared entry. A server never forgotten has no
// generation, and its entries are `library-views.v3.<libraryViewKey>`; while a library has no such
// key, its entry is read from the v2 map (else the v1 map), as read at launch; nothing is copied, and
// v2 and v1 are never written. Once a server has a generation, its entries are
// `library-views.v3.["<generation>","<server>","<viewer>","<library>"]` and nothing else counts.
const LIBRARY_VIEWS = 'library-views.v3';
const LIBRARY_VIEWS_V2 = 'library-views.v2';
const LIBRARY_VIEWS_V1 = 'library-views';
const entryKey = (key: string, generation: string | null) =>
  `${LIBRARY_VIEWS}.${generation ? JSON.stringify([generation, ...(JSON.parse(key) as string[])]) : key}`;
// `library-views.v3-gen.<serverId>`: the server's generation, a new random one each time it is forgotten.
const generationKey = (serverId: string) => `${LIBRARY_VIEWS}-gen.${serverId}`;
const GENERATION = /^[a-z0-9]{8,40}$/;
const newGeneration = () => (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).padEnd(8, '0');

type StorageEvents = { addEventListener(type: 'storage', listener: () => void): void; removeEventListener(type: 'storage', listener: () => void): void };

const parsed = (text: string | null): unknown => {
  try { return JSON.parse(text || 'null'); } catch { return null; /* Unreadable: no entry. */ }
};

/** The keys of the active viewer's entries for the libraries listed now. */
const viewerKeys = ({ auth: { serverId, viewerId }, libraries }: Pick<VelaState, 'auth' | 'libraries'>) =>
  serverId && viewerId ? (libraries.value ?? []).map(library => libraryViewKey(serverId, viewerId, library.id)) : [];

/** The server of an entry key, if it is one. */
const serverOf = (key: string): string | undefined => {
  const parts = parsed(key);
  return Array.isArray(parts) && parts.length === 3 && typeof parts[0] === 'string' ? parts[0] : undefined;
};

/** `storage.keys`, where the store lists its keys (the page's storage), finds a forgotten server's
 * stored entries to empty them; without it, only the entries this run knows are emptied. */
export function keepLibraryViews(store: Vela, storage: SecretStore & { keys?(): string[] }, page?: StorageEvents): () => void {
  // A read that throws is `undefined`: nothing is loaded from it or written over it.
  const read = (key: string): string | null | undefined => {
    try { return storage.get(key); } catch { return undefined; }
  };
  const write = (key: string, value: string) => {
    try { storage.set(key, value); return true; } catch { return false; /* Kept for this run only. */ }
  };
  // The text last read or written for each entry key, so an unchanged read changes nothing.
  const texts = new Map<string, string>();
  // Entries whose last read threw: a change to one is kept for this run, never written over it.
  const unread = new Set<string>();
  // An older map whose read throws gives no fallback this run, and an entry with no key of its own
  // is then unread: a change to it is kept for this run, never written over what could not be read.
  const v2 = read(LIBRARY_VIEWS_V2);
  const olderText = v2 === null ? read(LIBRARY_VIEWS_V1) : v2;
  const older = parsed(olderText ?? null);
  const fallback = (key: string): unknown => older && typeof older === 'object' ? (older as Record<string, unknown>)[key] : undefined;
  // The generation of the active server as read when its viewer loaded (signed in, or another
  // server or viewer made active): a string, or `null` for a server never forgotten. It holds only
  // while the stored generation is the same, which every read and save checks first: once it differs
  // (the server was forgotten, here or in another window) the window drops what it holds for that
  // server and writes nothing until its viewer loads again, so a save from a window opened before a
  // forget never lands over a choice made after it. A generation that cannot be read, or is
  // malformed, loads and writes nothing that time; if it could not be read when the viewer loaded,
  // the first read that finds none (a server never forgotten) takes that, and one that finds a
  // generation leaves the window without until its viewer loads again.
  let pin: { serverId: string; generation: string | null; stale: boolean } | undefined;
  const generationOf = (serverId: string): string | null | false => {
    const text = read(generationKey(serverId));
    return text === null ? null : text !== undefined && GENERATION.test(text) ? text : false;
  };
  const loadViewer = () => {
    const { serverId, viewerId } = store.getState().auth;
    const generation = serverId && viewerId ? generationOf(serverId) : false;
    pin = serverId && generation !== false ? { serverId, generation, stale: false } : undefined;
    texts.clear();
  };
  /** The stored generation of a server, while this window's pin holds; `false` otherwise. */
  const current = (serverId: string | undefined): string | null | false => {
    if (!serverId || pin?.stale || (pin && pin.serverId !== serverId)) return false;
    const generation = generationOf(serverId);
    if (generation === false) return false;
    if (!pin) {
      if (serverId !== store.getState().auth.serverId || generation !== null) return false;
      pin = { serverId, generation, stale: false };
    }
    if (generation === pin.generation) return generation;
    pin.stale = true;
    const held = store.getState().libraryViews;
    const kept = Object.fromEntries(Object.entries(held).filter(([key]) => serverOf(key) !== serverId));
    if (Object.keys(kept).length !== Object.keys(held).length) {
      refreshing = true;
      try { store.libraryViews.refresh(kept); } finally { refreshing = false; }
    }
    return false;
  };
  let saved = store.getState().libraryViews;
  let scope = store.getState();
  let refreshing = false;
  // Take these entries as stored now, without writing them back.
  const refresh = (keys: string[]) => {
    const next = { ...store.getState().libraryViews };
    let changed = false;
    for (const key of keys) {
      const generation = current(serverOf(key));
      const own = generation === false ? undefined : read(entryKey(key, generation));
      // A forgotten server's entry without a generation (stored before the forget, or by an earlier
      // build) no longer counts, and is emptied once read.
      if (generation && read(entryKey(key, null))) write(entryKey(key, null), '');
      const lost = own === undefined || (own === null && generation === null && olderText === undefined);
      // Stale part-way (a forget between two reads): what this refresh read is dropped too.
      if (generation === false && pin?.stale) return;
      if (lost) unread.add(key);
      else unread.delete(key);
      if (lost) continue;
      const earlier = own === null && generation === null ? fallback(key) : undefined;
      const text = own ?? (earlier ? JSON.stringify(earlier) : '');
      if (text === (texts.get(key) ?? (next[key] ? JSON.stringify(next[key]) : ''))) continue;
      texts.set(key, text);
      const choice = parsed(text);
      if (choice && typeof choice === 'object') next[key] = choice as (typeof next)[string];
      else delete next[key];
      changed = true;
    }
    if (!changed) return;
    refreshing = true;
    try { store.libraryViews.refresh(next); } finally { refreshing = false; }
  };
  const refreshViewer = () => refresh(viewerKeys(store.getState()));
  // Once a server's registry row is gone (at once, in the same turn): its new generation is stored,
  // which no entry stored before has; a write that fails is tried once more, and failing again throws
  // before anything else changes, so the removal stops and can be tried again. Then, as far as can be
  // found, its stored entries are emptied: on the page's storage those without a generation and
  // those of the generation it had (never another: the server added again in another tab may already
  // have saved under a newer one); on a native store those this run knows.
  const serverRemoved = (serverId: string) => {
    const old = generationOf(serverId);
    if (!write(generationKey(serverId), newGeneration()) && !write(generationKey(serverId), newGeneration())) {
      throw new Error('Library views could not be reset for this server');
    }
    if (pin?.serverId === serverId) pin.stale = true;
    const known = [...new Set([...texts.keys(), ...Object.keys(store.getState().libraryViews)])].filter(key => serverOf(key) === serverId);
    const names = known.flatMap(key => old ? [entryKey(key, old), entryKey(key, null)] : [entryKey(key, null)]);
    try {
      for (const name of storage.keys?.() ?? []) {
        const parts = name.startsWith(`${LIBRARY_VIEWS}.`) ? parsed(name.slice(LIBRARY_VIEWS.length + 1)) : undefined;
        if (!Array.isArray(parts)) continue;
        if (parts.length === 3 ? parts[0] === serverId : parts.length === 4 && !!old && parts[0] === old && parts[1] === serverId) names.push(name);
      }
    } catch { /* Not listed: the entries this run knows are emptied. */ }
    for (const name of new Set(names)) if (read(name)) write(name, '');
    for (const key of known) texts.delete(key);
  };
  const unsubscribe = store.subscribe(() => {
    const state = store.getState();
    const libraryViews = state.libraryViews;
    if (libraryViews !== saved) {
      const before = saved;
      saved = libraryViews;
      // Each changed or removed entry is written under its own key, and nothing else.
      if (!refreshing) for (const key of new Set([...Object.keys(before), ...Object.keys(libraryViews)])) {
        if (before[key] === libraryViews[key] || unread.has(key)) continue;
        const generation = current(serverOf(key));
        if (generation === false) continue;
        const text = libraryViews[key] ? JSON.stringify(libraryViews[key]) : '';
        if (write(entryKey(key, generation), text)) texts.set(key, text);
      }
    }
    if (state.auth.serverId !== scope.auth.serverId || state.auth.viewerId !== scope.auth.viewerId || state.libraries.value !== scope.libraries.value) {
      // A viewer loaded (signed in, or another server opened) reads the generations as stored now.
      const loaded = state.auth.serverId !== scope.auth.serverId || state.auth.viewerId !== scope.auth.viewerId;
      scope = state;
      if (loaded) loadViewer();
      refreshViewer();
    }
  });
  // A change applies to its entry as stored now, even before this tab has another tab's event.
  const beforeChange = (key: string) => refresh([key]);
  loadViewer();
  refreshViewer();
  page?.addEventListener('storage', refreshViewer);
  store.libraryViews.beforeChange = beforeChange;
  store.libraryViews.serverRemoved = serverRemoved;
  return () => {
    unsubscribe();
    page?.removeEventListener('storage', refreshViewer);
    if (store.libraryViews.beforeChange === beforeChange) store.libraryViews.beforeChange = undefined;
    if (store.libraryViews.serverRemoved === serverRemoved) store.libraryViews.serverRemoved = undefined;
  };
}

export function useLibraryViews(store: Vela): void {
  useEffect(() => keepLibraryViews(store, preferences,
    typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : undefined), [store]);
}
