/** Fit only whole lines in the room left by the required content. */
export function fittingLines(room: number, lineHeight: number, max: number, min = 0): number {
  return Math.max(min, Math.min(max, Math.floor(room / lineHeight)));
}
