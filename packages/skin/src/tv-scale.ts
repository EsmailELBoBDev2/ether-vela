import { tvInterfaceMultiplier, type TvInterfaceSize } from './tv-pixel-scale';

/** Points per design unit for geometry authored on a 1080-point TV canvas. */
export function tvCanvasScale(height: number): number {
  return Math.min(1, height / 1080);
}

/**
 * A length authored on the 1080-point TV canvas, in this screen's points: scaled by
 * `tvCanvasScale` on a TV, unchanged elsewhere, so a sheet takes the same share of
 * the screen on Apple TV (1080 pt) and Android TV (540 dp).
 */
export function tvCanvasPx(n: number, height: number, isTv: boolean, size?: TvInterfaceSize): number {
  const scaled = n * tvInterfaceMultiplier(size);
  return isTv ? Math.round(scaled * tvCanvasScale(height)) : scaled;
}

/** Ten-foot player controls have an additional 40% size allowance. */
export function tvControlScale(height: number, size?: TvInterfaceSize): number {
  return 1.4 * tvCanvasScale(height) * tvInterfaceMultiplier(size);
}

/** Points per unit for a sheet or page authored in phone and desktop points: the ten-foot allowance on
 * a TV, whose own points differ (Android TV has 540 lines, Apple TV 1080), and 1 elsewhere. */
export function sheetScale(height: number, size?: TvInterfaceSize): number {
  return size === undefined ? 1 : tvControlScale(height, size);
}
