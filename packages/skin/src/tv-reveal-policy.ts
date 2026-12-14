const MARGIN = 16;
const SCROLL_SETTLE_MS = 320;

export function revealOffset(y: number, targetHeight: number, offset: number, height: number, topBar: number, full: boolean): number | undefined {
  const clear = topBar + MARGIN;
  if (y - offset < clear) return Math.max(0, y - clear);
  const bottom = y + targetHeight + MARGIN;
  if (full && bottom > offset + height) return Math.min(y - clear, bottom - height);
  return undefined;
}

/** A new focus stop can ask for the same destination while the native scroll is still in flight. */
export function revealScrollDeduplicator<T>() {
  let pending: { view: T; y: number; until: number } | undefined;
  return (view: T, y: number | undefined, offset: number, animated: boolean, now: number): number | undefined => {
    if (y === undefined) {
      if (pending?.view === view && Math.abs(offset - pending.y) < 1) pending = undefined;
      return undefined;
    }
    if (Math.abs(y - offset) < 1) {
      pending = undefined;
      return undefined;
    }
    if (animated && pending?.view === view && pending.y === y && now < pending.until) return undefined;
    pending = animated ? { view, y, until: now + SCROLL_SETTLE_MS } : undefined;
    return y;
  };
}
