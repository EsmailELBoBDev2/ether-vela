/** Points per design unit for geometry authored on a 1080-point TV canvas. */
export function tvCanvasScale(height: number): number {
  return Math.min(1, height / 1080);
}

/**
 * A length authored on the 1080-point TV canvas, in this screen's points: scaled by
 * `tvCanvasScale` on a TV, unchanged elsewhere, so a sheet takes the same share of
 * the screen on Apple TV (1080 pt) and Android TV (540 dp).
 */
export function tvCanvasPx(n: number, height: number, isTv: boolean): number {
  return isTv ? Math.round(n * tvCanvasScale(height)) : n;
}

/** Ten-foot player controls have an additional 40% size allowance. */
export function tvControlScale(height: number): number {
  return 1.4 * tvCanvasScale(height);
}
