import { length, type Viewport } from '../../css';
import { SMALL_TITLE_GRID_GAP, SMALL_TITLE_GRID_MIN, TITLE_GRID_GAP, TITLE_GRID_MIN } from '../../resolve/vela-base/cards';

/** The built-in search grid's poster width before any result is laid out. */
export function searchPosterWidth(viewport: Viewport, density: number): number {
  const small = viewport.tvInterfaceSize === undefined && viewport.width < 640;
  const measure = { viewport, fontSize: 16, axis: 'x' as const };
  const px = Number(length('1px', measure));
  const padding = Number(length(small ? '18px' : 'max(28px, 4vw)', measure));
  const track = viewport.width - 2 * padding - (viewport.sides?.left ?? 0) - (viewport.sides?.right ?? 0);
  const gap = (small ? SMALL_TITLE_GRID_GAP : TITLE_GRID_GAP) * px;
  const min = (small ? SMALL_TITLE_GRID_MIN : TITLE_GRID_MIN) * px;
  const columns = Math.max(1, Math.floor((track + gap) / (min + gap)));
  return Math.ceil((track - gap * (columns - 1)) / columns * density);
}
