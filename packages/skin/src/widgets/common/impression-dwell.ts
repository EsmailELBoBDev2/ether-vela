// Count only uninterrupted exposure of at least half the target.
export const IMPRESSION_RATIO = 0.5;
export const IMPRESSION_DWELL_MS = 600;

export class ImpressionDwell {
  private since: number | undefined;

  sample(visible: boolean, now: number): boolean {
    if (!visible) {
      this.since = undefined;
      return false;
    }
    this.since ??= now;
    return now - this.since >= IMPRESSION_DWELL_MS;
  }
}

export interface Bounds { x: number; y: number; width: number; height: number }

export function intersection(a: Bounds, b: Bounds): Bounds {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return {
    x, y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y),
  };
}

export function inViewport(target: Bounds, viewport: Bounds): boolean {
  if (!(target.width > 0 && target.height > 0)) return false;
  const visible = intersection(target, viewport);
  return visible.width * visible.height >= target.width * target.height * IMPRESSION_RATIO;
}
