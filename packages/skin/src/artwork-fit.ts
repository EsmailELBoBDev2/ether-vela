import type { ImageContentFit } from 'expo-image';

export type ArtworkFit = 'cover' | 'contain';

const containInset = 12;

/** The image occupies an inset rectangle for contain art, revealing the existing surface. */
export function artworkPresentation(fit: ArtworkFit | undefined, defaultFit: ImageContentFit = 'cover') {
  const inset = fit === 'contain' ? containInset : 0;
  return {
    contentFit: fit ?? defaultFit,
    inset,
    frame: { position: 'absolute', top: inset, right: inset, bottom: inset, left: inset } as const,
  };
}

export function artworkFitBinding(source: string): string {
  const slot = /^\{((?:card|hero|detail)\.(?:poster|backdrop|thumbnail))\}$/.exec(source);
  return slot ? `${slot[1]}Fit` : '';
}

const imageFrameKeys = new Set(['position', 'top', 'right', 'bottom', 'left', 'width', 'height', 'flexShrink', 'pointerEvents']);

/** An absolutely positioned image with layout-only styling can carry its own frame. */
export function plainArtworkFrame(style: Record<string, unknown>): boolean {
  return style.position === 'absolute' && Object.keys(style).every(key => imageFrameKeys.has(key));
}

/** Only simple server URLs are interchangeable. Keep the original loader for bundled assets,
 * custom headers, explicit cache keys, and other source-specific options. */
export function simpleArtworkUri(source: number | { uri?: string } | undefined): string | undefined {
  if (!source || typeof source !== 'object' || Object.keys(source).length !== 1) return;
  return source.uri && /^https?:\/\//i.test(source.uri) ? source.uri : undefined;
}
