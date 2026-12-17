import type { Card, Row } from '@vela/core';

type WarmRow = Pick<Row, 'presentation'> & { items: readonly Pick<Card, 'poster' | 'backdrop'>[] };

/** Use the same server-sized URLs as the rendered cards. Include the partial tile at
 * the trailing edge. Ranked rows reserve extra space for the leading numeral. */
export function homeWarmArtwork(rows: readonly WarmRow[], width: number) {
  const tile = Math.min(232, Math.max(150, width * 0.124));
  const seen = new Set<string>();
  for (const row of rows) {
    const pitch = tile + (row.presentation === 'ranked' ? 100 : 18);
    const visible = Math.ceil(width / pitch);
    for (const card of row.items.slice(0, visible)) {
      const image = card.poster || card.backdrop;
      if (image) seen.add(image);
    }
  }
  return [...seen];
}

/** Each committed page can advance once. Leave retries to the scroll sentinel. */
export function homePageWarmup() {
  const requested = new Set<string>();
  return (cursor: string | undefined) => {
    if (!cursor || requested.has(cursor)) return false;
    requested.add(cursor);
    return true;
  };
}

/** A page arriving or a watch-state update replaces the pending work. Requests already
 * started still count against the limit until the image loader settles them. */
export function homeArtworkQueue(load: (url: string) => Promise<unknown>) {
  let pending: string[] = [];
  let tried = new Set<string>();
  let active = 0;
  function pump() {
    while (active < 2 && pending.length) {
      const url = pending.shift()!;
      tried.add(url);
      active++;
      void load(url).catch(() => undefined).finally(() => {
        active--;
        pump();
      });
    }
  }
  return {
    update(urls: readonly string[]) {
      const current = new Set(urls);
      tried = new Set([...tried].filter(url => current.has(url)));
      pending = [...current].filter(url => !tried.has(url));
      pump();
    },
    stop() { pending = []; },
  };
}
