import { tvInterfaceMultiplier, type TvInterfaceSize } from './tv-pixel-scale';

/** Points per design unit for geometry authored on a 1080-point TV canvas. */
export function tvCanvasScale(height: number): number {
  return Math.min(1, height / 1080);
}

/**
 * A length authored on the 1080-point TV canvas, in this screen's points: scaled by
 * `tvCanvasScale` on a TV, unchanged elsewhere, so a sheet takes the same share of
 * the screen on Apple TV (1080 pt) and Android TV (540 dp).
 */
export function tvCanvasPx(n: number, height: number, isTv: boolean, size?: TvInterfaceSize): number {
  const scaled = n * tvInterfaceMultiplier(size);
  return isTv ? Math.round(scaled * tvCanvasScale(height)) : scaled;
}

/** Ten-foot player controls have an additional 40% size allowance. */
export function tvControlScale(height: number, size?: TvInterfaceSize): number {
  return 1.4 * tvCanvasScale(height) * tvInterfaceMultiplier(size);
}

/** Points per unit for a sheet or page authored in phone and desktop points: the ten-foot allowance on
 * a TV, whose own points differ (Android TV has 540 lines, Apple TV 1080), and 1 elsewhere. */
export function sheetScale(height: number, size?: TvInterfaceSize): number {
  return size === undefined ? 1 : tvControlScale(height, size);
}

/** The viewport for host-authored CSS. Both its text and its boxes use sheet units. */
export function sheetViewport<T extends { height: number; tvInterfaceSize?: TvInterfaceSize; pxScale?: number }>(viewport: T): T {
  if (viewport.tvInterfaceSize === undefined) return viewport;
  return { ...viewport, pxScale: sheetScale(viewport.height, viewport.tvInterfaceSize) };
}

const LENGTH = /^(?:width|height|minWidth|minHeight|maxWidth|maxHeight|top|bottom|left|right|start|end|inset(?:Block|Inline)?(?:Start|End)?|(?:margin|padding)(?:Top|Right|Bottom|Left|Start|End|Horizontal|Vertical|Block|Inline)?|(?:rowGap|columnGap|gap|flexBasis)|border(?:Top|Bottom|Left|Right|Start|End|TopLeft|TopRight|BottomLeft|BottomRight|TopStart|TopEnd|BottomStart|BottomEnd)?(?:Width|Radius)|fontSize|lineHeight|letterSpacing|textIndent|shadowRadius|elevation|outlineWidth|outlineOffset)$/;

/** Scale numeric layout lengths in a React Native stylesheet, preserving other values. */
export function scaleStyleSheet<T extends Record<string, object>>(styles: T, scale: number): T {
  if (scale === 1) return styles;
  return Object.fromEntries(Object.entries(styles).map(([name, style]) => [
    name,
    Object.fromEntries(Object.entries(style).map(([key, value]) => [
      key, typeof value === 'number' && LENGTH.test(key) ? value * scale : value,
    ])),
  ])) as T;
}
