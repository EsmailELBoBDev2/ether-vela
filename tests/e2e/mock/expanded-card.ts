import { expect } from 'e2e';
import type { Locator } from 'playwright-core';

const art = (tile: Locator) => tile.evaluate(button => {
  const root = button.parentElement!;
  const picture = [...root.children].find(child => child !== button && child.querySelector('img, video'))!;
  const { left, right, top, bottom } = picture.getBoundingClientRect();
  return { left, right, top, bottom };
});

/** The gap between two resting cards, read before either is hovered. */
export async function restingGap(left: Locator, right: Locator) {
  const gap = (await art(right)).left - (await art(left)).right;
  expect(gap).toBeGreaterThan(0);
  return gap;
}

/** A card widened for its trailer keeps its place: level with the posters beside it, and the row's
 * own gap on both sides. Painted bounds, so a skin's hover lift counts (offset sizes leave it out). */
export async function expectSeatedInRow(card: Locator, left: Locator, right: Locator, gap: number) {
  await expect.poll(async () => {
    const [before, wide, after] = [await art(left), await art(card), await art(right)];
    const off = [wide.top - before.top, wide.bottom - before.bottom, wide.top - after.top, wide.bottom - after.bottom,
      wide.left - before.right - gap, after.left - wide.right - gap];
    return off.map(value => Math.round(Math.abs(value)));
  }).toEqual([0, 0, 0, 0, 0, 0]);
}
