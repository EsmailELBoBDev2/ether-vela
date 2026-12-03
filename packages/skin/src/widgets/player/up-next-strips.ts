// Where the video is composited beneath the page, the Up Next backdrop leaves the picture's inset open.

/** Offsets from the stage's edges, as the watch gives the picture's frames. */
export interface Edges { left: number; top: number; right: number; bottom: number }
export interface Strip { key: 'top' | 'bottom' | 'left' | 'right'; from: Edges; to: Edges }

const KEYS = ['top', 'bottom', 'left', 'right'] as const;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The stage minus the inset: full-width bands above and below it and two pieces level with it. */
function around(inset: Edges, width: number, height: number): Edges[] {
  const x0 = clamp(inset.left, 0, width), x1 = clamp(width - inset.right, x0, width);
  const y0 = clamp(inset.top, 0, height), y1 = clamp(height - inset.bottom, y0, height);
  return [
    { left: 0, top: 0, right: 0, bottom: height - y0 },
    { left: 0, top: y1, right: 0, bottom: 0 },
    { left: 0, top: y0, right: width - x0, bottom: height - y1 },
    { left: x1, top: y0, right: 0, bottom: height - y1 },
  ];
}

const empty = (e: Edges, width: number, height: number) => e.left + e.right >= width || e.top + e.bottom >= height;

/** The strips at both ends of the inset's animation. Their edges are linear in the inset's, so the
 * progress that moves the inset keeps them on its edges; a strip empty at both ends is dropped. */
export function upNextStrips(from: Edges, to: Edges, width: number, height: number): Strip[] {
  const start = around(from, width, height), end = around(to, width, height);
  return KEYS.map((key, i) => ({ key, from: start[i]!, to: end[i]! }))
    .filter(strip => !(empty(strip.from, width, height) && empty(strip.to, width, height)));
}
