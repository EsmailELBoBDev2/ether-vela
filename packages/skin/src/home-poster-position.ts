export interface PosterRect { x: number; y: number; width: number; height: number }

/** Window coordinates include the horizontal shelf's current scroll offset. */
export function homePosterPosition(art: PosterRect, content: PosterRect): PosterRect | null {
  if (art.width <= 0 || art.height <= 0 || content.width <= 0 || content.height <= 0) return null;
  return { x: art.x - content.x, y: art.y - content.y, width: art.width, height: art.height };
}

export function samePosterPosition(a: PosterRect | null, b: PosterRect | null): boolean {
  return a === b || !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}
