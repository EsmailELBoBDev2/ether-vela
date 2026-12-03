// The tab and sort each viewer last chose in each library belong to this device (core
// store/library-views.ts). Each library's entry is stored under its own key, so a save writes only
// that entry and can never erase another library's, whatever another browser tab writes meanwhile.
// The entries of the active viewer's libraries are read when that viewer or the library list
// changes and on the page's `storage` event when another tab writes, and a library's own entry again
// before each change to it (so the change applies to the entry as stored at that moment). Two tabs saving the same library at once:
// the later write wins that one entry. Storage reads and writes are synchronous (SecretStore:
// localStorage on the web). When a server is forgotten, every stored entry for it is cleared, for
// every viewer, loaded or not: the page's storage lists its keys; a native store cannot, so there
// each server has an index of the entry keys written for it (see `indexed`).
import { useEffect } from 'react';
import { libraryViewKey, type SecretStore, type Vela, type VelaState } from '@vela/core';
import { preferences } from './data/preferences';

// v3: one key per entry, `library-views.v3.<libraryViewKey>`; an empty value is a cleared entry.
// While a library has no v3 key, its entry is read from the v2 map (else the v1 map), as read at
// launch; nothing is copied, and v2 and v1 are never written. The first save or clear writes the key.
const LIBRARY_VIEWS = 'library-views.v3';
const LIBRARY_VIEWS_V2 = 'library-views.v2';
const LIBRARY_VIEWS_V1 = 'library-views';
const entryKey = (key: string) => `${LIBRARY_VIEWS}.${key}`;
// Native only: `library-views.v3-server.<serverId>`, a JSON list of the entry keys written for it.
const serverIndex = (serverId: string) => `${LIBRARY_VIEWS}-server.${serverId}`;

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
 * entries; without it, saves keep an index of them for each server. */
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
  let saved = store.getState().libraryViews;
  let scope = store.getState();
  let refreshing = false;
  // Take these entries as stored now, without writing them back.
  const refresh = (keys: string[]) => {
    const next = { ...store.getState().libraryViews };
    let changed = false;
    for (const key of keys) {
      const own = read(entryKey(key));
      const lost = own === undefined || (own === null && olderText === undefined);
      if (lost) unread.add(key);
      else unread.delete(key);
      if (lost) continue;
      const earlier = own === null ? fallback(key) : undefined;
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
  // On a store that cannot list its keys, an entry is written only once its server's index names it,
  // so no stored entry is missing from the index. A native store has one writer, this run, and its
  // calls are synchronous, so the index's read and write cannot interleave with another's.
  const indexed = (key: string) => {
    if (storage.keys) return true;
    const serverId = serverOf(key);
    if (!serverId) return false;
    const text = read(serverIndex(serverId));
    const list = parsed(text ?? null) ?? [];
    if (text === undefined || !Array.isArray(list)) return false;
    return list.includes(key) || write(serverIndex(serverId), JSON.stringify([...list, key]));
  };
  // Every stored entry of a forgotten server is cleared, whoever saved it. The older maps are only
  // read: each of the server's entries there gets an empty key of its own, which stands over it, so
  // the server added again does not read it back (the empty key holds no choice). On a native store
  // the index keeps the keys whose clear failed, so the next forget tries them again.
  const serverRemoved = (serverId: string) => {
    for (const name of [LIBRARY_VIEWS_V2, LIBRARY_VIEWS_V1]) {
      const map = parsed(read(name) ?? null);
      if (!map || typeof map !== 'object' || Array.isArray(map)) continue;
      for (const key of Object.keys(map)) {
        if (serverOf(key) === serverId && read(entryKey(key)) === null && write(entryKey(key), '')) texts.set(key, '');
      }
    }
    // The index is read once. One that cannot be read, or holds no list, is left as it is for the
    // next forget; only the entries this run held were cleared.
    const indexText = storage.keys ? null : read(serverIndex(serverId));
    const indexList = parsed(indexText ?? null) ?? [];
    const indexOk = indexText !== undefined && Array.isArray(indexList);
    let keys: unknown = [];
    try {
      keys = storage.keys
        ? storage.keys().filter(name => name.startsWith(`${LIBRARY_VIEWS}.`)).map(name => name.slice(LIBRARY_VIEWS.length + 1))
        : indexOk ? indexList : [];
    } catch { /* Not listed: the entries held were cleared. */ }
    const failed: string[] = [];
    for (const key of Array.isArray(keys) ? keys : []) {
      if (typeof key !== 'string' || serverOf(key) !== serverId) continue;
      const text = read(entryKey(key));
      if (text === null || text === '') continue;
      if (text !== undefined && write(entryKey(key), '')) texts.set(key, '');
      else failed.push(key);
    }
    if (!storage.keys && indexOk && indexText) write(serverIndex(serverId), failed.length ? JSON.stringify(failed) : '');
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
        const text = libraryViews[key] ? JSON.stringify(libraryViews[key]) : '';
        if ((!text || indexed(key)) && write(entryKey(key), text)) texts.set(key, text);
      }
    }
    if (state.auth.serverId !== scope.auth.serverId || state.auth.viewerId !== scope.auth.viewerId || state.libraries.value !== scope.libraries.value) {
      scope = state;
      refreshViewer();
    }
  });
  // A change applies to its entry as stored now, even before this tab has another tab's event.
  const beforeChange = (key: string) => refresh([key]);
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
