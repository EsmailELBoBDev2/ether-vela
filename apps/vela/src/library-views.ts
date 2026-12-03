// The tab and sort each viewer last chose in each library belong to this device (core
// store/library-views.ts). Each library's entry is stored under its own key, so a save writes only
// that entry and can never erase another library's, whatever another browser tab writes meanwhile.
// The entries of the active viewer's libraries are read when that viewer or the library list
// changes and on the page's `storage` event when another tab writes, and a library's own entry again
// before each change to it (so the change applies to the entry as stored at that moment). Two tabs saving the same library at once:
// the later write wins that one entry. Storage reads and writes are synchronous (SecretStore:
// localStorage on the web) and SecretStore cannot list its keys, so nothing here needs to: when a
// server is forgotten, the entries this run holds for it are cleared, and any others stay stored.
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

type StorageEvents = { addEventListener(type: 'storage', listener: () => void): void; removeEventListener(type: 'storage', listener: () => void): void };

const parsed = (text: string | null): unknown => {
  try { return JSON.parse(text || 'null'); } catch { return null; /* Unreadable: no entry. */ }
};

/** The keys of the active viewer's entries for the libraries listed now. */
const viewerKeys = ({ auth: { serverId, viewerId }, libraries }: Pick<VelaState, 'auth' | 'libraries'>) =>
  serverId && viewerId ? (libraries.value ?? []).map(library => libraryViewKey(serverId, viewerId, library.id)) : [];

export function keepLibraryViews(store: Vela, storage: SecretStore, page?: StorageEvents): () => void {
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
        if (write(entryKey(key), text)) texts.set(key, text);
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
  return () => {
    unsubscribe();
    page?.removeEventListener('storage', refreshViewer);
    if (store.libraryViews.beforeChange === beforeChange) store.libraryViews.beforeChange = undefined;
  };
}

export function useLibraryViews(store: Vela): void {
  useEffect(() => keepLibraryViews(store, preferences,
    typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : undefined), [store]);
}
