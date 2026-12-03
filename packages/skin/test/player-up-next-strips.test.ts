// On the desktop shells the video is composited beneath the page, so the Up Next backdrop is
// drawn as strips around the animated inset instead of one layer over it (issue #104).
import { expect, test } from 'bun:test';
import { upNextStrips, type Edges, type Strip } from '../src/widgets/player/up-next-strips';

const W = 1280, H = 720;
const full: Edges = { left: 0, top: 0, right: 0, bottom: 0 };
const preview: Edges = { left: 852, top: 40, right: 64, bottom: 475 };

const area = (e: Edges) => Math.max(0, W - e.left - e.right) * Math.max(0, H - e.top - e.bottom);
function overlap(a: Edges, b: Edges) {
  const w = Math.min(W - a.right, W - b.right) - Math.max(a.left, b.left);
  const h = Math.min(H - a.bottom, H - b.bottom) - Math.max(a.top, b.top);
  return Math.max(0, w) * Math.max(0, h);
}
const mix = (a: Edges, b: Edges, t: number): Edges =>
  ({ left: a.left + (b.left - a.left) * t, top: a.top + (b.top - a.top) * t, right: a.right + (b.right - a.right) * t, bottom: a.bottom + (b.bottom - a.bottom) * t });

/** The strips at one end tile the stage minus the (clamped) inset: inside it, no overlaps, nothing missing. */
function expectTiles(rects: Edges[], inset: Edges) {
  const hole = { left: Math.max(0, inset.left), top: Math.max(0, inset.top), right: Math.max(0, inset.right), bottom: Math.max(0, inset.bottom) };
  for (const [i, r] of rects.entries()) {
    expect(Math.min(r.left, r.top, r.right, r.bottom)).toBeGreaterThanOrEqual(0);
    expect(overlap(r, hole)).toBe(0);
    for (const other of rects.slice(i + 1)) expect(overlap(r, other)).toBe(0);
  }
  expect(rects.reduce((sum, r) => sum + area(r), 0)).toBeCloseTo(W * H - area(hole), 6);
}
const at = (strips: Strip[], end: 'from' | 'to') => strips.map(s => s[end]);

test('four strips cover the stage around the inset with no overlap and no gap', () => {
  const strips = upNextStrips(preview, preview, W, H);
  expect(strips.map(s => s.key)).toEqual(['top', 'bottom', 'left', 'right']);
  expectTiles(at(strips, 'to'), preview);
  expect(strips[0]!.to).toEqual({ left: 0, top: 0, right: 0, bottom: 680 });
  expect(strips[3]!.to).toEqual({ left: 1216, top: 40, right: 0, bottom: 475 });
});

test('an inset touching an edge drops the strip on that side', () => {
  const corner: Edges = { left: 900, top: 0, right: 0, bottom: 500 };
  const strips = upNextStrips(corner, corner, W, H);
  expect(strips.map(s => s.key)).toEqual(['bottom', 'left']);
  expectTiles(at(strips, 'to'), corner);
});

test('the strips follow the inset from the full picture to the preview', () => {
  const strips = upNextStrips(full, preview, W, H);
  // Empty at the start (the picture fills the stage), the full frame at the end; none is dropped.
  expect(strips.map(s => s.key)).toEqual(['top', 'bottom', 'left', 'right']);
  expect(strips.every(s => area(s.from) === 0)).toBe(true);
  expectTiles(at(strips, 'to'), preview);
  // Each edge is linear in the inset's, so the same progress keeps the strips on the inset's edges.
  for (const t of [0.25, 0.5, 0.9]) {
    const inset = mix(full, preview, t);
    const between = strips.map(s => mix(s.from, s.to, t));
    const exact = at(upNextStrips(inset, inset, W, H), 'to');
    for (const [i, e] of exact.entries()) for (const side of ['left', 'top', 'right', 'bottom'] as const) expect(between[i]![side]).toBeCloseTo(e[side], 6);
    expectTiles(between, inset);
  }
});

test('a degenerate inset leaves the strips covering the stage and stays inside it', () => {
  const flat: Edges = { left: 300, top: 360, right: 300, bottom: 360 };
  expect(upNextStrips(flat, flat, W, H).map(s => s.key)).toEqual(['top', 'bottom']);
  expectTiles(at(upNextStrips(flat, flat, W, H), 'to'), flat);
  const inverted: Edges = { left: 900, top: 500, right: 900, bottom: 500 };
  const strips = upNextStrips(inverted, inverted, W, H);
  for (const s of strips) expect(Math.min(s.to.left, s.to.top, s.to.right, s.to.bottom)).toBeGreaterThanOrEqual(0);
  expect(strips.reduce((sum, s) => sum + area(s.to), 0)).toBe(W * H);
  const outside: Edges = { left: -40, top: -20, right: 600, bottom: 300 };
  expectTiles(at(upNextStrips(outside, outside, W, H), 'to'), outside);
  expect(upNextStrips(full, full, W, H)).toEqual([]);
});
