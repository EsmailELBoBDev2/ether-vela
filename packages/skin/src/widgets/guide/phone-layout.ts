/** The upright guide's preview, as tall as its header where the four actions still fit on one line beside it. */
export function phonePreviewHeight(width: number, side: number): number {
  const actions = 4 * 44 + 3 * 4;
  return Math.max(60, Math.min(86, Math.floor((width - side * 2 - 8 - actions) * 9 / 16)));
}

// The gap keeps bounce and small layout changes from toggling the preview.
export function phonePreviewFolded(folded: boolean, offset: number): boolean {
  'worklet';
  return folded ? offset > 2 : offset >= 48;
}

export function groupSwipeClaim(open: boolean, startX: number, dx: number, dy: number): boolean {
  return startX >= 20 && (open ? -dx : dx) >= 10 && Math.abs(dx) > Math.abs(dy) * 1.5;
}

export function groupSwipeOpen(open: boolean, dx: number, velocity: number, width: number): boolean {
  const direction = open ? -1 : 1;
  const distance = direction * dx;
  const speed = direction * velocity;
  if (speed <= -0.45) return open;
  const changed = distance >= width * 0.35 || (distance >= 12 && speed >= 0.45);
  return changed ? !open : open;
}
