// The tab and sort each viewer last chose in each library belong to this device (core
// store/library-views.ts): read at launch, then each entry the app changes or removes is written
// over what is stored at that moment, so a second browser tab's entries survive, and the app takes
// what is stored for every other entry; that tab's writes come back through the page's `storage`
// event. Storage reads and writes are synchronous (SecretStore: localStorage on the web), so each
// read, merge and write runs whole, with nothing else in this tab between them.
import { useEffect } from 'react';
import type { SecretStore, Vela } from '@vela/core';
import { preferences } from './data/preferences';

// v2 holds the same map as v1, written entry by entry. A v1 map (written whole from one launch's
// snapshot) is read while no v2 map is stored, and v2 is then written, even empty, so v1 is never
// read again; v1 itself is left as it is.
const LIBRARY_VIEWS = 'library-views.v2';
const LIBRARY_VIEWS_V1 = 'library-views';

type StorageEvents = { addEventListener(type: 'storage', listener: () => void): void; removeEventListener(type: 'storage', listener: () => void): void };

const parsed = (text: string | null): unknown => {
  try { return JSON.parse(text ?? 'null'); } catch { return null; /* Unreadable: start empty. */ }
};

export function keepLibraryViews(store: Vela, storage: SecretStore, page?: StorageEvents): () => void {
  // A read that throws is `undefined`: nothing is loaded, migrated or written over from it.
  const read = (key: string): string | null | undefined => {
    try { return storage.get(key); } catch { return undefined; }
  };
  let stored = read(LIBRARY_VIEWS);
  const v1 = stored === null ? read(LIBRARY_VIEWS_V1) : undefined;
  // Migrated only from a v1 read that worked (absent counts): a failed one is tried again next launch.
  const migrate = stored === null && v1 !== undefined;
  store.libraryViews.load(parsed((stored === null ? v1 : stored) ?? null));
  // Only after hydrating: what is written is always the store's own, never an earlier snapshot.
  let saved = store.getState().libraryViews;
  let refreshing = false;
  // Memory takes `text` as stored, without writing it back.
  const take = (text: string | null) => {
    stored = text;
    refreshing = true;
    try { store.libraryViews.refresh(parsed(text)); } finally { refreshing = false; }
  };
  const write = (value: string) => {
    try { storage.set(LIBRARY_VIEWS, value); } catch { return; /* Kept for this run only. */ }
    take(value);
  };
  if (migrate) write(JSON.stringify(saved));
  const unsubscribe = store.subscribe(() => {
    const libraryViews = store.getState().libraryViews;
    if (libraryViews === saved) return;
    const before = saved;
    saved = libraryViews;
    if (refreshing) return;
    const now = read(LIBRARY_VIEWS);
    if (now === undefined) return;
    const current = parsed(now);
    const next: Record<string, unknown> = current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(libraryViews)])) {
      if (before[key] === libraryViews[key]) continue;
      if (libraryViews[key]) next[key] = libraryViews[key];
      else delete next[key];
    }
    write(JSON.stringify(next));
  });
  const refresh = () => {
    const now = read(LIBRARY_VIEWS);
    if (now !== undefined && now !== stored) take(now);
  };
  page?.addEventListener('storage', refresh);
  // A change applies to what is stored now, even before this tab has another tab's event.
  store.libraryViews.beforeChange = refresh;
  return () => {
    unsubscribe();
    page?.removeEventListener('storage', refresh);
    if (store.libraryViews.beforeChange === refresh) store.libraryViews.beforeChange = undefined;
  };
}

export function useLibraryViews(store: Vela): void {
  useEffect(() => keepLibraryViews(store, preferences,
    typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : undefined), [store]);
}
