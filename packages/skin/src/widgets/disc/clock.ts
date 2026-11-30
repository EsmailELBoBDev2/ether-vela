// Pure sprite clock, button state resolution, accessible labels, and atlas collection for MenuScene.
import { spriteFrame, type MenuButton, type MenuScene, type Sprite } from '@vela/core';

export type ButtonVisualState = 'normal' | 'selected' | 'activated';

/** Active sprite for a button in a given visual state. Normal buttons on DVD menus often have
 * no sprite because their resting art is baked into the background video/still. */
export function buttonSprite(button: MenuButton, state: ButtonVisualState): Sprite | undefined {
  if (state === 'activated') return button.activated ?? button.selected ?? button.normal;
  if (state === 'selected') return button.selected ?? button.normal;
  return button.normal;
}

/** Accessible name for a disc menu button: the authored label when present, else "Button <N>". */
export function buttonLabel(button: MenuButton, index: number): string {
  const trimmed = button.label?.trim();
  if (trimmed) return trimmed;
  if (button.number !== undefined && Number.isFinite(button.number)) return `Button ${button.number}`;
  return `Button ${index + 1}`;
}

/** Resolve a valid enabled button id for initial or synced focus. */
export function resolveInitialFocus(scene: Pick<MenuScene, 'buttons' | 'focus'>, focus?: string): string | undefined {
  if (focus !== undefined && scene.buttons.some(b => b.id === focus && !b.disabled)) return focus;
  if (scene.focus !== undefined && scene.buttons.some(b => b.id === scene.focus && !b.disabled)) return scene.focus;
  return scene.buttons.find(b => !b.disabled)?.id;
}

/** Total positive duration of all frames in a sprite, in milliseconds. */
export function spriteDurationMs(sprite: Sprite | undefined): number {
  if (!sprite) return 0;
  let total = 0;
  for (const frame of sprite.frames) {
    if (Number.isFinite(frame.durationMs) && frame.durationMs > 0) total += frame.durationMs;
  }
  return total;
}

/**
 * Milliseconds until the sprite advances to its next frame, or `null` when no future frame
 * transition will occur (single-frame still, zero total duration, or non-looping sprite on its
 * final frame).
 */
export function nextFrameDelayMs(sprite: Sprite, elapsedMs: number): number | null {
  const { frames } = sprite;
  if (frames.length <= 1) return null;
  const total = spriteDurationMs(sprite);
  if (total <= 0) return null;
  const t = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  if (!sprite.loop && t >= total) return null;
  const pos = sprite.loop ? t % total : t;
  let acc = 0;
  for (let i = 0; i < frames.length; i++) {
    const len = Number.isFinite(frames[i]!.durationMs) && frames[i]!.durationMs > 0 ? frames[i]!.durationMs : 0;
    acc += len;
    if (pos < acc) {
      // On the last frame of a non-looping sprite, holding it forever needs no further tick.
      if (!sprite.loop && i === frames.length - 1) return null;
      return acc - pos;
    }
  }
  return null;
}

/** Re-export core's pure frame lookup so scene consumers have one clock module. */
export { spriteFrame };

/** Every unique sprite atlas URL referenced by a scene's layers and button states. */
export function collectAtlasUrls(scene: Pick<MenuScene, 'layers' | 'buttons'>): string[] {
  const urls = new Set<string>();
  for (const layer of scene.layers) {
    if (layer.sprite.atlas) urls.add(layer.sprite.atlas);
  }
  for (const button of scene.buttons) {
    if (button.normal?.atlas) urls.add(button.normal.atlas);
    if (button.selected?.atlas) urls.add(button.selected.atlas);
    if (button.activated?.atlas) urls.add(button.activated.atlas);
  }
  return [...urls];
}
