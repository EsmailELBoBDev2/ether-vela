interface VerticalExtent { y: number; height: number }

/** Travel just far enough to clear the reserved edge, bounded by the authored frame. */
export function captionDisplacement(
  edge: 'top' | 'bottom' | undefined, top: number, bottom: number,
  picture: VerticalExtent, available: VerticalExtent,
): number {
  if (edge === 'top' && available.y > picture.y) {
    return Math.max(0, Math.min(available.y - top, picture.y + picture.height - bottom));
  }
  const safeBottom = available.y + available.height;
  if (edge === 'bottom' && safeBottom < picture.y + picture.height) {
    return -Math.max(0, Math.min(bottom - safeBottom, top - picture.y)) || 0;
  }
  return 0;
}
