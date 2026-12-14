/** Portrait Fill can crop most of a wide picture out of the text's line width.
 * Use the fitted height there. In Fit and in landscape, keep the renderer's
 * existing picture-height reference. */
export function captionTextHeightOverride(
  width: number, height: number, aspect: number, fill: boolean,
): number | undefined {
  if (!fill || width >= height || width <= 0 || !(aspect > 0) || !Number.isFinite(aspect)) return undefined;
  return captionAuthoredSize(width, height, aspect).height;
}

/** Keep the authored caption canvas proportional and inside the visible picture. */
export function captionAuthoredSize(width: number, height: number, aspect: number) {
  if (!(aspect > 0) || !Number.isFinite(aspect)) return { width, height };
  return { width: Math.min(width, height * aspect), height: Math.min(height, width / aspect) };
}

/** Match the phone's standard dialogue size in view points at the default viewer setting. */
export function portraitCaptionMinimum(
  width: number, height: number, touch: boolean, handsetLandscape = false,
): number | undefined {
  return touch && width > 0 && width < 600 && height > width && !handsetLandscape ? 16 : undefined;
}
