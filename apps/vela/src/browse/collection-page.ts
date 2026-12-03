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

export function useCollectionPage(id: string, playlist = false, rowId?: string): CollectionState {
  const store = useVela();
  const current = useVelaState(state => state.collections[id]);
  const hasOrigin = !playlist && !!rowId;
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ id: string; rowId: string; attempt: number; rows?: CollectionRowsModel; failed?: true }>();
  const result = hasOrigin && answer?.id === id && answer.rowId === rowId && answer.attempt === attempt ? answer : undefined;
  const missing = current === undefined;

  useEffect(() => {
    if (playlist || !rowId || !id) return;
    const request = new AbortController();
    void store.catalogue.openCollection(id, rowId, request.signal).then(
      rows => { if (!request.signal.aborted) setAnswer({ id, rowId, attempt, rows: rows ?? undefined }); },
      () => { if (!request.signal.aborted) setAnswer({ id, rowId, attempt, failed: true }); },
    );
    return () => request.abort();
  }, [store, id, rowId, playlist, attempt]);

  useEffect(() => {
    if (!hasOrigin && missing && id) void (playlist ? store.playlists.open(id) : store.catalogue.collection(id));
  }, [store, id, missing, playlist, hasOrigin]);

  const page = useMemo<CollectionPage>(
    () => ({ kind: 'collection', rowsPage: result?.rows, model: current?.value, moreLoading: !!current?.value && current.load === 'loading' }),
    [current, result],
  );
  const load: Env['load'] = result?.failed ? 'failed' : result?.rows ? 'ready'
    : hasOrigin && !result ? 'loading' : current?.load === 'failed' ? 'failed' : current?.value ? 'ready' : 'loading';
  const more = useCallback(() => void (playlist ? store.playlists.open(id, true) : store.catalogue.collection(id, true)), [store, id, playlist]);
  const retry = useCallback(() => {
    if (hasOrigin) setAttempt(value => value + 1);
    else void (playlist ? store.playlists.open(id) : store.catalogue.collection(id));
  }, [store, id, playlist, hasOrigin]);

  return { page, load, more, retry };
}
