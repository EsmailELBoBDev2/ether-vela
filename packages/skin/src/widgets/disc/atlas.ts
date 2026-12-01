// Shared atlas intrinsic dimension cache and CSS image-rendering hint for pixel-exact cropping.
import type { AtlasSize } from './layout';

const sizes = new Map<string, AtlasSize>();
const listeners = new Set<() => void>();

export function getAtlasSize(url: string): AtlasSize | undefined {
  return sizes.get(url);
}

export function setAtlasSize(url: string, size: AtlasSize): void {
  if (!url || !Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) {
    return;
  }
  const existing = sizes.get(url);
  if (existing && existing.width === size.width && existing.height === size.height) return;
  sizes.set(url, { width: size.width, height: size.height });
  for (const listener of listeners) listener();
}

export function subscribeAtlasSize(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Clear cached atlas dimensions (used by tests). */
export function resetAtlasCache(): void {
  sizes.clear();
  for (const listener of listeners) listener();
}

export const DISC_SCALING_CSS = `
[data-disc-scaling="pixelated"],
[data-disc-scaling="pixelated"] img {
  image-rendering: crisp-edges;
  image-rendering: pixelated;
}
[data-disc-scaling="smooth"],
[data-disc-scaling="smooth"] img {
  image-rendering: auto;
}
`;

const STYLE_ID = 'vela-disc-scene-scaling';

interface MinimalDocument {
  getElementById(id: string): unknown;
  createElement(tag: string): { id: string; textContent: string };
  head?: { appendChild(node: unknown): void };
}

/** Install the CSS image-rendering rules once in DOM hosts (no-op natively). */
export function ensureDiscScalingStyles(): void {
  const doc = (globalThis as { document?: MinimalDocument }).document;
  if (!doc || typeof doc.getElementById !== 'function' || doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = DISC_SCALING_CSS;
  doc.head?.appendChild(style);
}
