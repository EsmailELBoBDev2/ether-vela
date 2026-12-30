// Featured-title indicators remain pointer/touch conveniences but never enter directional focus.
import type { RNode } from './resolve';

/** Whether a press is one of the pager's per-title segments: a pickHero naming its own item. */
export function isHeroSegment(action: string | undefined, arg: string, itemIndex: number, inHeroes: boolean): boolean {
  return action === 'pickHero' && inHeroes && arg === String(itemIndex);
}

/** Whether a press drives the hero's rotation (a segment, previous or next, or the pause control). */
export function isHeroControl(action: string | undefined, arg: string): boolean {
  return action === 'pickHero' || (action === 'toggle' && arg === 'hero-paused');
}

const pointerRows = new WeakMap<RNode, boolean>();

/** Whether a box holds pointer-only controls and nothing else the remote could want: Prism's dots
 * in their capsule. Android makes every row that can scroll a focus stop, so on a TV such a row
 * must not scroll, or the remote lands on it with nothing to press. */
export function isPointerRow(node: RNode): boolean {
  const known = pointerRows.get(node);
  if (known !== undefined) return known;
  let pointer = false;
  const passive = (child: RNode): boolean => {
    if (child.kind === 'repeat') return passive(child.item);
    if (child.kind !== 'box') return child.kind === 'text' || child.kind === 'icon' || child.kind === 'image';
    if (child.press) {
      if (child.directionalFocus !== false) return false;
      pointer = true;
    }
    return child.children.every(passive);
  };
  const found = passive(node) && pointer;
  pointerRows.set(node, found);
  return found;
}
