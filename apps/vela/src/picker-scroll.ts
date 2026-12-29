import type { ImageSource } from 'expo-image';

type YRange = { y: number; height: number };

/** As many cards as fit at their least width, sharing the whole row. */
export function pickerCardWidth(row: number, least: number, gap: number): number {
  const columns = Math.max(1, Math.floor((row + gap) / (least + gap)));
  return Math.floor((row - gap * (columns - 1)) / columns);
}

/** Scroll just enough to reveal a card and its surrounding space. */
export function pickerRevealOffset(card: YRange, viewport: YRange, padding: number): number {
  const top = Math.max(0, card.y - padding);
  const bottom = card.y + card.height + padding;
  if (viewport.y > top || bottom - top > viewport.height) return top;
  return Math.max(viewport.y, bottom - viewport.height);
}

/** Keep focusable cards mounted while restricting decoded artwork to the viewport. */
export function pickerPreviewVisible(card: YRange | undefined, viewport: YRange): boolean {
  return !!card && viewport.height > 0 && card.y < viewport.y + viewport.height && card.y + card.height > viewport.y;
}

/** Intrinsic dimensions on a resolved asset can override the image view's decode size. */
export function pickerPreviewSource(source: (ImageSource & { scale?: number }) | undefined): ImageSource | undefined {
  if (!source) return undefined;
  const { width, height, scale, ...request } = source;
  return request;
}
