import type { Card, Row } from '@vela/core';

type WarmRow = Pick<Row, 'card'> & { items: readonly Pick<Card, 'shape' | 'poster' | 'backdrop'>[] };

/** The next three shelves, capped at three artworks per shelf. */
export function homeWarmArtwork(rows: readonly WarmRow[]) {
  const seen = new Set<string>();
  return rows.slice(0, 3).flatMap((row, index) => row.items.slice(index === 0 ? 3 : 0, index === 0 ? 6 : 3).flatMap(card => {
    const shape = card.shape || row.card || 'poster';
    const image = (shape === 'landscape' ? card.backdrop || card.poster : card.poster || card.backdrop);
    if (!image || seen.has(image)) return [];
    seen.add(image);
    return [{ image, shape }];
  }));
}
