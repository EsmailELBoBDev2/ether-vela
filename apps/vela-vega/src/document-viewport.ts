import { tvPixelScale } from '../../../packages/skin/src/tv-pixel-scale';

// Vega reports a density-independent window. Give the renderer the same reference scale
// used for fixed document lengths on other logical TV canvases.
export const documentPixelScale = tvPixelScale;
