import type { MenuScene, Sprite } from '../wire';

export type DiscDirection = 'up' | 'down' | 'left' | 'right';

/** Follow the disc's authored links through disabled buttons. A dead end keeps the current focus. */
export function nextButton(scene: MenuScene, focus: string | undefined, direction: DiscDirection): string | undefined {
  const current = scene.buttons.find(button => button.id === focus);
  if (!current) return scene.buttons.find(button => button.id === scene.focus && !button.disabled)?.id
    ?? scene.buttons.find(button => !button.disabled)?.id;
  const seen = new Set([current.id]);
  let next = current.neighbours[direction];
  while (next !== undefined && !seen.has(next)) {
    seen.add(next);
    const button = scene.buttons.find(candidate => candidate.id === next);
    if (!button) break;
    if (!button.disabled) return button.id;
    next = button.neighbours[direction];
  }
  return current.disabled ? undefined : current.id;
}

/** The visible frame at elapsed milliseconds since entering this sprite state. */
export function spriteFrame(sprite: Sprite, elapsedMs: number): Sprite['frames'][number] | undefined {
  const { frames } = sprite;
  const duration = (ms: number) => Number.isFinite(ms) && ms > 0 ? ms : 0;
  const total = frames.reduce((sum, frame) => sum + duration(frame.durationMs), 0);
  let t = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  if (sprite.loop && total > 0) t %= total;
  for (const frame of frames) {
    const length = duration(frame.durationMs);
    if (t < length) return frame;
    t -= length;
  }
  return frames[frames.length - 1];
}
