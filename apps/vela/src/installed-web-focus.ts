export type Direction = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

export function isDirection(key: string): key is Direction {
  return key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown';
}

type Point = { x: number; y: number };

/** Prefer a nearby control in the same row or column. */
export function nextDirectionalTarget<T>(
  from: Point, direction: Direction, candidates: readonly T[], position: (target: T) => Point,
): T | undefined {
  const horizontal = direction === 'ArrowLeft' || direction === 'ArrowRight';
  const sign = direction === 'ArrowLeft' || direction === 'ArrowUp' ? -1 : 1;
  let best: T | undefined;
  let distance = Infinity;
  for (const target of candidates) {
    const { x, y } = position(target);
    const dx = x - from.x;
    const dy = y - from.y;
    const forward = sign * (horizontal ? dx : dy);
    if (forward <= 0) continue;
    const cross = Math.abs(horizontal ? dy : dx);
    const score = forward + cross * 3;
    if (score < distance) {
      best = target;
      distance = score;
    }
  }
  return best;
}

/** Leave a single-line editor vertically, or horizontally at the end of its text. */
export function textKeepsDirection(
  direction: Direction, start: number | null, end: number | null, length: number,
): boolean {
  if (direction === 'ArrowUp' || direction === 'ArrowDown') return false;
  if (start === null || end === null || start !== end) return true;
  return direction === 'ArrowLeft' ? start > 0 : end < length;
}
