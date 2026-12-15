/** Points per design unit for geometry authored on a 1080-point TV canvas. */
export function tvCanvasScale(height: number): number {
  return Math.min(1, height / 1080);
}

/** Ten-foot player controls have an additional 40% size allowance. */
export function tvControlScale(height: number): number {
  return 1.4 * tvCanvasScale(height);
}
