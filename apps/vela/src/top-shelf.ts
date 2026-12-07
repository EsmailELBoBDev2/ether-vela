// Apple TV's Top Shelf follows Home's Continue Watching row for the signed-in viewer
// (modules/vela-top-shelf): written when it changes, cleared on sign-out and for a new viewer.
// Nothing happens where there is no Top Shelf (topShelfWriter is null there).
import { useEffect, useMemo } from 'react';
import type { EpisodeSpoilerSettings, VelaState } from '@vela/core';
import { TopShelfSync, topShelfOwner, topShelfWriter } from '@vela/top-shelf';
import { homeForNavigation } from './navigation';
import { topShelfRows } from './top-shelf-rows';

const sync = topShelfWriter
  ? new TopShelfSync(topShelfWriter, error => console.warn('Vela Top Shelf update incomplete', error))
  : null;

// Presentation settings can make a new row array before a new viewer's Home is ready.
const homeRevisions = new WeakMap<NonNullable<VelaState['home']['value']>, number>();

export function useTopShelf(
  auth: VelaState['auth'], home: VelaState['home'], spoilers: EpisodeSpoilerSettings, hidden?: readonly string[],
): void {
  const value = home.value;
  const rows = useMemo(() => sync ? topShelfRows(homeForNavigation(value, true, hidden)?.rows, spoilers) : undefined,
    [value, hidden, spoilers]);
  useEffect(() => {
    if (!sync) return;
    if (value && !homeRevisions.has(value)) homeRevisions.set(value, auth.revision);
    sync.update({
      phase: auth.phase,
      owner: topShelfOwner(auth.serverId, auth.viewerId),
      revision: auth.revision,
      rows: value && homeRevisions.get(value) === auth.revision ? rows : undefined,
    });
  }, [auth.phase, auth.serverId, auth.viewerId, auth.revision, value, rows]);
}
