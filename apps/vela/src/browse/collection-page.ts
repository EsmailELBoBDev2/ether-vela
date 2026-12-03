import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CollectionRowsModel } from '@vela/core';
import { useVela, useVelaState } from '@vela/core/react';
import type { Env } from '@vela/skin';
import type { CollectionPage } from '@vela/skin/src/widgets/library/model';

export interface CollectionState {
  page: CollectionPage;
  load: Env['load'];
  more(): void;
  retry(): void;
}

export function useCollectionPage(id: string, playlist = false, grid = false): CollectionState {
  const store = useVela();
  const current = useVelaState(state => state.collections[id]);
  const shared = !playlist && !grid;
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ id: string; attempt: number; rows?: CollectionRowsModel; failed?: true }>();
  const result = shared && answer?.id === id && answer.attempt === attempt ? answer : undefined;
  const missing = current === undefined;

  useEffect(() => {
    if (!shared || !id) return;
    const request = new AbortController();
    void store.catalogue.openCollection(id, request.signal).then(
      rows => { if (!request.signal.aborted) setAnswer({ id, attempt, rows: rows ?? undefined }); },
      () => { if (!request.signal.aborted) setAnswer({ id, attempt, failed: true }); },
    );
    return () => request.abort();
  }, [store, id, shared, attempt]);

  useEffect(() => {
    if (!shared && missing && id) void (playlist ? store.playlists.open(id) : store.catalogue.collection(id));
  }, [store, id, missing, playlist, shared]);

  const page = useMemo<CollectionPage>(
    () => ({ kind: 'collection', rowsPage: result?.rows, model: current?.value, moreLoading: !!current?.value && current.load === 'loading' }),
    [current, result],
  );
  const load: Env['load'] = result?.failed ? 'failed' : result?.rows ? 'ready'
    : shared && !result ? 'loading' : current?.load === 'failed' ? 'failed' : current?.value ? 'ready' : 'loading';
  const more = useCallback(() => void (playlist ? store.playlists.open(id, true) : store.catalogue.collection(id, true)), [store, id, playlist]);
  const retry = useCallback(() => {
    if (shared) setAttempt(value => value + 1);
    else void (playlist ? store.playlists.open(id) : store.catalogue.collection(id));
  }, [store, id, playlist, shared]);

  return { page, load, more, retry };
}
