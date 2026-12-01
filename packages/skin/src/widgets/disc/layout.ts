// Pure geometry, scaling, pixel-exact sprite cropping and pointer hit-testing for MenuScene.
import type { MenuButton, MenuScene, Rect } from '@vela/core';
import type { Viewport } from '../../css';

export interface DiscInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DiscBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SceneFrame extends DiscBox {
  /** Scale from disc coordinate X (0..scene.width) to scene frame points. */
  scaleX: number;
  /** Scale from disc coordinate Y (0..scene.height) to scene frame points. */
  scaleY: number;
}

export interface AtlasSize {
  width: number;
  height: number;
}

export interface SpriteCrop {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Nearest-neighbour for upscaled low-res DVD subpictures; smooth filtering for Blu-ray HDMV art
 * and downscaled scenes. */
export type DiscScalingMode = 'pixelated' | 'smooth';

export const ZERO_INSETS: DiscInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/** DVD menus use 720x480 (NTSC) or 720x576 (PAL) 2-bit palette subpictures with hard edges. */
const DVD_MAX_WIDTH = 720;

export function aspectRatioOf(aspect: MenuScene['aspect']): number {
  return aspect === '4:3' ? 4 / 3 : 16 / 9;
}

/** Extract safe-area insets from a SkinHost Viewport (honouring `sides` when the host already
 * subtracted horizontal safe margins from `viewport.width`). */
export function insetsFromViewport(viewport?: Viewport | null): DiscInsets {
  if (!viewport) return ZERO_INSETS;
  return {
    top: Math.max(0, viewport.insets.top),
    bottom: Math.max(0, viewport.insets.bottom),
    left: Math.max(0, viewport.sides?.left ?? viewport.insets.left),
    right: Math.max(0, viewport.sides?.right ?? viewport.insets.right),
  };
}

/** Full stage dimensions from a SkinHost Viewport (including `sides` when present). */
export function stageSizeFromViewport(viewport?: Viewport | null): { width: number; height: number } {
  if (!viewport) return { width: 0, height: 0 };
  const left = viewport.sides?.left ?? 0;
  const right = viewport.sides?.right ?? 0;
  return {
    width: Math.max(0, viewport.width + left + right),
    height: Math.max(0, viewport.height),
  };
}

/** Letterbox or pillarbox a MenuScene to its display aspect ratio inside the safe area. */
export function sceneFrame(
  container: { width: number; height: number },
  insets: DiscInsets,
  scene: Pick<MenuScene, 'width' | 'height' | 'aspect'>,
): SceneFrame {
  const safeLeft = Math.max(0, insets.left);
  const safeTop = Math.max(0, insets.top);
  const safeRight = Math.max(0, insets.right);
  const safeBottom = Math.max(0, insets.bottom);
  const safeWidth = Math.max(0, container.width - safeLeft - safeRight);
  const safeHeight = Math.max(0, container.height - safeTop - safeBottom);
  if (safeWidth <= 0 || safeHeight <= 0) {
    return { left: safeLeft, top: safeTop, width: 0, height: 0, scaleX: 0, scaleY: 0 };
  }
  const dar = aspectRatioOf(scene.aspect);
  const wider = safeWidth / safeHeight > dar;
  const width = wider ? safeHeight * dar : safeWidth;
  const height = wider ? safeHeight : safeWidth / dar;
  const left = safeLeft + (safeWidth - width) / 2;
  const top = safeTop + (safeHeight - height) / 2;
  const scaleX = scene.width > 0 ? width / scene.width : 0;
  const scaleY = scene.height > 0 ? height / scene.height : 0;
  return { left, top, width, height, scaleX, scaleY };
}

/** Map a rect from disc coordinates (0..scene.width, 0..scene.height) into the letterboxed scene frame. */
export function scaleRect(rect: Rect, frame: Pick<SceneFrame, 'scaleX' | 'scaleY'>): DiscBox {
  return {
    left: rect.x * frame.scaleX,
    top: rect.y * frame.scaleY,
    width: Math.max(0, rect.width * frame.scaleX),
    height: Math.max(0, rect.height * frame.scaleY),
  };
}

/**
 * Choose sprite scaling based on the disc's native graphic resolution and target size:
 * - DVD subpictures (<= 720 px wide) are 4-color hard-edged bitmaps; upscaling them with
 *   nearest-neighbour (`pixelated`) keeps highlight borders, arrows and aliased text crisp
 *   instead of bilinear mush, and prevents adjacent atlas frames from bleeding at seams.
 * - Blu-ray HDMV graphics (> 720 px wide, 1080p full-color RGBA) and any downscaled scene use
 *   high-quality smooth scaling (`smooth`) so anti-aliased art never shimmers or drops 1 px lines.
 */
export function spriteScalingMode(
  scene: Pick<MenuScene, 'width' | 'height'>,
  frame: Pick<DiscBox, 'width' | 'height'>,
): DiscScalingMode {
  const isDvd = scene.width > 0 && scene.width <= DVD_MAX_WIDTH;
  const upscaled = frame.width > scene.width || frame.height > scene.height;
  return isDvd && upscaled ? 'pixelated' : 'smooth';
}

/**
 * Compute the offset and scaled dimensions of the full sprite atlas image inside an
 * `overflow: 'hidden'` box of size `(box.width, box.height)` so that `frameRect` fills the box
 * pixel-for-pixel.
 */
export function spriteCropRect(
  box: Pick<DiscBox, 'width' | 'height'>,
  frameRect: Rect,
  atlas: AtlasSize,
): SpriteCrop {
  if (
    box.width <= 0 ||
    box.height <= 0 ||
    frameRect.width <= 0 ||
    frameRect.height <= 0 ||
    atlas.width <= 0 ||
    atlas.height <= 0
  ) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const sx = box.width / frameRect.width;
  const sy = box.height / frameRect.height;
  return {
    left: -frameRect.x * sx,
    top: -frameRect.y * sy,
    width: atlas.width * sx,
    height: atlas.height * sy,
  };
}

/** Hit-test a point in scene-frame-local coordinates against enabled buttons (topmost in paint order wins). */
export function hitTestButton(
  scene: Pick<MenuScene, 'buttons'>,
  frame: Pick<SceneFrame, 'scaleX' | 'scaleY'>,
  x: number,
  y: number,
): MenuButton | undefined {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
  for (let i = scene.buttons.length - 1; i >= 0; i--) {
    const button = scene.buttons[i]!;
    if (button.disabled) continue;
    const box = scaleRect(button.rect, frame);
    if (box.width <= 0 || box.height <= 0) continue;
    if (x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height) {
      return button;
    }
  }
  return undefined;
}

/** Hit-test a point in outer stage coordinates against enabled buttons. */
export function hitTestStage(
  scene: Pick<MenuScene, 'buttons'>,
  frame: SceneFrame,
  stageX: number,
  stageY: number,
): MenuButton | undefined {
  return hitTestButton(scene, frame, stageX - frame.left, stageY - frame.top);
}
