type ScrubBounds = { x: number; width: number };
type ScrubTrack = {
  measureInWindow(callback: (x: number, y: number, width: number) => void): void;
  getBoundingClientRect?(): Pick<DOMRect, 'left' | 'width'>;
  ownerDocument?: unknown;
};

export type ScrubGesture = {
  pageX: number;
  released: boolean;
  bounds?: ScrubBounds;
};

/** Take DOM measurements in page coordinates, the same CSS pixels as the responder's pageX. */
export function measureScrubTrack(track: ScrubTrack, measured: (bounds: ScrubBounds) => void) {
  const viewport = (track.ownerDocument as Document | null | undefined)?.defaultView;
  if (viewport && track.getBoundingClientRect) {
    const { left, width } = track.getBoundingClientRect();
    measured({ x: left + viewport.scrollX, width });
  } else {
    track.measureInWindow((x, _y, width) => measured({ x, width }));
  }
}

export function scrubPosition(pageX: number, { x, width }: ScrubBounds, duration: number): number | null {
  if (!Number.isFinite(pageX) || !Number.isFinite(x) || !Number.isFinite(width) || width <= 0 ||
      !Number.isFinite(duration) || duration <= 0) return null;
  return Math.min(1, Math.max(0, (pageX - x) / width)) * duration;
}

/** A quick release can precede native measurement. Keep its position, without issuing a seek yet. */
export function scrubResult(gesture: ScrubGesture, duration: number) {
  const position = gesture.bounds ? scrubPosition(gesture.pageX, gesture.bounds, duration) : null;
  return {
    preview: gesture.released ? null : position,
    seek: gesture.released ? position : null,
  };
}
