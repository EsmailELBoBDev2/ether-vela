import type { LinearGradient, RadialGradient } from '../../../packages/skin/src/css';

type Gradient = LinearGradient | RadialGradient;
type Colour = readonly [red: number, green: number, blue: number, alpha: number];
type Sample = [red: number, green: number, blue: number, alpha: number];
const CLEAR: Colour = [0, 0, 0, 0];

function sampleStops(colours: Colour[], locations: number[], offset: number, sample: Sample): Colour {
  let next = 0;
  while (next < locations.length && offset >= locations[next]) next++;
  if (next === 0) return colours[0];
  if (next === locations.length) return colours[next - 1];
  const from = colours[next - 1];
  const to = colours[next];
  const t = (offset - locations[next - 1]) / (locations[next] - locations[next - 1]);
  sample[0] = from[0] + (to[0] - from[0]) * t;
  sample[1] = from[1] + (to[1] - from[1]) * t;
  sample[2] = from[2] + (to[2] - from[2]) * t;
  sample[3] = from[3] + (to[3] - from[3]) * t;
  return sample;
}

function prepare(gradient: Gradient, resolveColour: (color: string) => number | undefined) {
  const colours = gradient.colors.map((color): Colour => {
    const argb = resolveColour(color);
    if (argb === undefined) return CLEAR;
    const a = (argb >>> 24) / 255;
    return [((argb >>> 16) & 255) * a, ((argb >>> 8) & 255) * a, (argb & 255) * a, a];
  });
  const locations = gradient.locations.reduce<number[]>((ordered, stop) => {
    ordered.push(Math.min(1, Math.max(ordered[ordered.length - 1] ?? 0, stop)));
    return ordered;
  }, []);
  if ('radius' in gradient) {
    const { centre, radius } = gradient;
    return { offset: (x: number, y: number) => Math.hypot(
      (x - centre.x) / Math.max(radius.x, Number.EPSILON),
      (y - centre.y) / Math.max(radius.y, Number.EPSILON)),
    colours, locations };
  }
  const { start, end } = gradient;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const squared = dx * dx + dy * dy;
  return { offset: (x: number, y: number) => squared ? ((x - start.x) * dx + (y - start.y) * dy) / squared : 1,
    colours, locations };
}

/** Rasterize normalized layers back to front, with one texel across an invariant axis. */
export function gradientPixels(layers: readonly Gradient[], resolveColour: (color: string) => number | undefined) {
  const constantX = layers.every(layer => 'start' in layer && Math.abs(layer.start.x - layer.end.x) < 1e-9);
  const constantY = layers.every(layer => 'start' in layer && Math.abs(layer.start.y - layer.end.y) < 1e-9);
  const width = constantX ? 1 : constantY ? 256 : 96;
  const height = constantY ? 1 : constantX ? 256 : 96;
  const data = new Uint8ClampedArray(width * height * 4);
  const prepared = layers.map(layer => prepare(layer, resolveColour));
  // Reuse the interpolation buffer across pixels. These textures are first drawn on Home's
  // opening frame, where allocating another colour tuple per pixel stalls the Vega JS thread.
  const sample: Sample = [0, 0, 0, 0];
  const lastColumn = Math.max(width - 1, 1);
  const lastRow = Math.max(height - 1, 1);
  for (let y = 0; y < height; y++) {
    const v = y / lastRow;
    for (let x = 0; x < width; x++) {
      const u = x / lastColumn;
      let red = 0, green = 0, blue = 0, alpha = 0;
      for (let layer = 0; layer < prepared.length; layer++) {
        const { offset, colours, locations } = prepared[layer];
        const colour = sampleStops(colours, locations, offset(u, v), sample);
        const a = colour[3];
        const remaining = 1 - a;
        red = colour[0] + red * remaining;
        green = colour[1] + green * remaining;
        blue = colour[2] + blue * remaining;
        alpha = a + alpha * remaining;
      }
      const at = (y * width + x) * 4;
      if (alpha === 0) continue;
      data[at] = red / alpha;
      data[at + 1] = green / alpha;
      data[at + 2] = blue / alpha;
      data[at + 3] = alpha * 255;
    }
  }
  return { width, height, data: new Uint8Array(data.buffer) };
}
