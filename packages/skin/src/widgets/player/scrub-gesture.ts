type ScrubBounds = { x: number; width: number };
type ScrubTrack = {
  measureInWindow(callback: (x: number, y: number, width: number) => void): void;
  getBoundingClientRect?(): Pick<DOMRect, 'left' | 'width'>;
  ownerDocument?: unknown;
};

export type ScrubGesture = {
  pageX: number;
  released: boolean;
  moved?: boolean;
  lastSeek?: { seconds: number; at: number };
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

/** Keep the track's painted position inside its ends, even before duration is known. */
export function scrubFraction(seconds: number, duration: number): number {
  return duration > 0 ? Math.max(0, Math.min(1, seconds / duration)) : 0;
}

/** A quick release can precede native measurement. Keep its position, without issuing a seek yet. */
export function scrubResult(gesture: ScrubGesture, duration: number, liveSeekAt?: number) {
  const position = gesture.bounds ? scrubPosition(gesture.pageX, gesture.bounds, duration) : null;
  const last = gesture.lastSeek;
  const liveSeek = gesture.moved && liveSeekAt !== undefined &&
    (!last || liveSeekAt - last.at >= 250);
  return {
    preview: gesture.released ? null : position,
    seek: (gesture.released || liveSeek) && position !== last?.seconds ? position : null,
  };
}

/** One responder owns its measurement, including a release before the native result arrives. */
export function scrubResponder(update: (gesture: ScrubGesture | null) => void) {
  let active: ScrubGesture | null = null;
  return {
    begin(track: ScrubTrack | null, pageX: number) {
      if (!track) return;
      const press: ScrubGesture = { pageX, released: false };
      active = press;
      measureScrubTrack(track, bounds => {
        if (active !== press) return;
        press.bounds = bounds;
        if (press.released) active = null;
        update(press);
      });
    },
    move(pageX: number) {
      if (!active || active.released) return;
      active.pageX = pageX;
      update(active);
    },
    release(pageX: number) {
      if (!active || active.released) return;
      const press = active;
      press.pageX = pageX;
      press.released = true;
      if (press.bounds) active = null;
      update(press);
    },
    cancel(resetPreview = true) {
      active = null;
      if (resetPreview) update(null);
    },
  };
}
