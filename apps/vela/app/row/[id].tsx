import { useEffect, useRef } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { useVela, useVelaState } from '@vela/core/react';
import { homeHiddenLibraries, libraryCardArtwork } from '@vela/core';
import type { SkinHost } from '@vela/skin';
import { readOnPastHidden, rowForNavigation } from '../../src/navigation';
import { DocumentScreen } from '../../src/screen';

/** Reuse the active skin's collection grid, including its scroll continuation and Back. */
export default function RowPage() {
  const { id = '', from } = useLocalSearchParams<{ id: string; from?: string }>();
  const store = useVela();
  const current = useVelaState(state => state.rows[id]);
  useEffect(() => {
    if (id && (!current || (current.load === 'ready' && current.value?.continuation === 'more' && !current.value.nextCursor))) void store.rows.load(id, false, from === 'home');
  }, [id, current, store, from]);
  const hidden = useVelaState(homeHiddenLibraries);
  const row = rowForNavigation(current?.value, from === 'home', hidden);
  // Cards shown when the viewer asked for more, and pages read on since: a page whose titles are all
  // in hidden libraries adds no card, so the next is read straight away (a few times at most).
  const more = useRef<{ shown: number; pages: number } | undefined>(undefined);
  useEffect(() => {
    const asked = more.current;
    if (!asked || current?.load !== 'ready') return;
    if (!readOnPastHidden(asked.shown, row, asked.pages)) { more.current = undefined; return; }
    more.current = { shown: asked.shown, pages: asked.pages + 1 };
    void store.rows.load(id, true, from === 'home');
    // Once per read of the row, which `row` follows from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, current, store]);
  // The row's card (round draws square here), else landscape for episodes and resumes, else poster.
  const shape = (row?.card === 'round' ? 'square' : row?.card) ?? (row?.items.length && row.items.every(item => item.kind === 'episode' || (item.progressSeconds > 0 && !item.played)) ? 'landscape' : 'poster');
  const page = (host: SkinHost): SkinHost => ({ ...host,
    env: { ...host.env, load: current?.load === 'failed' ? 'failed' : row ? 'ready' : 'loading',
      collection: { kind: 'row', model: row ? { name: row.name, items: row.items.map(card => libraryCardArtwork(card, shape)), more: !!row.nextCursor, complete: row.continuation === 'exhausted' } : undefined, moreLoading: current?.load === 'loading', card: shape },
    },
    dispatch: (action, arg) => {
      if (action === 'collectionMore') {
        if (current?.load === 'failed') return;
        more.current = { shown: row?.items.length ?? 0, pages: 0 };
        void store.rows.load(id, true, from === 'home');
        return;
      }
      if (action === 'retry') { void store.rows.load(id, !!row, from === 'home'); return; }
      host.dispatch(action, arg);
    },
  });
  return <DocumentScreen route="collection" entry={id} page={page} />;
}
