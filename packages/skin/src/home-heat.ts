import type { Card, Row } from '@vela/core';

type WarmRow = Pick<Row, 'presentation'> & { items: readonly Pick<Card, 'poster' | 'backdrop'>[] };

/** The Home template uses poster first, falling back to backdrop even on a wide frame.
 * Only request the visible prefix. The first three cards already mount at launch. */
export function homeWarmArtwork(rows: readonly WarmRow[]) {
  const seen = new Set<string>();
  const images: string[] = [];
  for (const [index, row] of rows.entries()) {
    const visible = row.presentation === 'ranked' ? 5 : 7;
    for (const [slot, card] of row.items.slice(0, visible).entries()) {
      const image = card.poster || card.backdrop;
      if (!image || seen.has(image)) continue;
      seen.add(image);
      if (index || slot >= 3) images.push(image);
    }
  }
  return images;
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
