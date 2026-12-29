export const TV_INTERFACE_SCALES = { small: 1.25, normal: 1.5, large: 1.75 } as const;
export type TvInterfaceSize = keyof typeof TV_INTERFACE_SCALES;
export const DEFAULT_TV_INTERFACE_SIZE: TvInterfaceSize = 'normal';

/** The change from Small for geometry authored in host points. */
export function tvInterfaceMultiplier(size?: TvInterfaceSize): number {
  return size === undefined ? 1 : TV_INTERFACE_SCALES[size] / TV_INTERFACE_SCALES.small;
}

/** Android TV and Vega report logical points (often 960×540). Keep document
 * lengths at the same fraction of the screen as on the 1920×1080 canvas. */
export function tvPixelScale(width: number, height: number, size: TvInterfaceSize = 'small'): number {
  const scale = TV_INTERFACE_SCALES[size];
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return scale;
  return scale * Math.min(width / 1920, height / 1080);
}

/** Points per unit for ten-foot geometry authored on a 1080-line canvas. */
export function tenFootUnit(width: number, height: number, size?: TvInterfaceSize): number {
  return tvPixelScale(width, height, size) / TV_INTERFACE_SCALES.small;
}

/** Responsive rules describe the TV arrangement independently of point density and
 * interface size. Layout and fitting still use the actual space available. */
export function responsiveWidth(width: number, tv?: boolean): number {
  return tv ? Math.max(1920, width) : width;
}
