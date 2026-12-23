import { expect } from 'e2e';
import type { Locator } from 'playwright-core';

/** What a card's picture paints: its image inside every frame that clips it. */
export const paintedPicture = (tile: Locator) => tile.evaluate(button => {
  let root: Element = button;
  while (root.parentElement!.querySelectorAll('[data-testid^="title-title-"]').length < 2) root = root.parentElement!;
  const image = [...root.querySelectorAll('img')].find(img => img.getBoundingClientRect().width > 40)!;
  let { left, right, top, bottom } = image.getBoundingClientRect();
  for (let box = image.parentElement!; box !== root.parentElement; box = box.parentElement!) {
    if (getComputedStyle(box).overflowX !== 'hidden') continue;
    const clip = box.getBoundingClientRect();
    left = Math.max(left, clip.left); right = Math.min(right, clip.right);
    top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom);
  }
  return { left, right, top, bottom };
});

/** The gap between two resting cards, read before either is hovered. */
export async function restingGap(left: Locator, right: Locator) {
  const gap = (await paintedPicture(right)).left - (await paintedPicture(left)).right;
  expect(gap).toBeGreaterThan(0);
  return gap;
}

/** A card widened for its trailer keeps its place: level with the posters beside it, and the row's
 * own gap on both sides. Painted bounds, so a skin's hover lift counts (offset sizes leave it out). */
export async function expectSeatedInRow(card: Locator, left: Locator, right: Locator, gap: number) {
  await expect.poll(async () => {
    const [before, wide, after] = [await paintedPicture(left), await paintedPicture(card), await paintedPicture(right)];
    const off = [wide.top - before.top, wide.bottom - before.bottom, wide.top - after.top, wide.bottom - after.bottom,
      wide.left - before.right - gap, after.left - wide.right - gap];
    return off.map(value => Math.round(Math.abs(value)));
  }).toEqual([0, 0, 0, 0, 0, 0]);
}
