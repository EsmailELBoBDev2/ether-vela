type YRange = { y: number; height: number };

/** Scroll just enough to reveal a card and its surrounding space. */
export function pickerRevealOffset(card: YRange, viewport: YRange, padding: number): number {
  const top = Math.max(0, card.y - padding);
  const bottom = card.y + card.height + padding;
  if (viewport.y > top || bottom - top > viewport.height) return top;
  return Math.max(viewport.y, bottom - viewport.height);
}
