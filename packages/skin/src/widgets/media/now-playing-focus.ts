import type { TvFocusMode } from '../../tv-focus';

export const NOW_PLAYING_PLAY = 'now-playing-toggle';

/** Prefer Play from the first draw and request it once the transport is laid out. */
export function nowPlayingFirstFocus({ tv, open, laidOut, entered }: {
  tv: boolean;
  open: boolean;
  laidOut: boolean;
  entered: boolean;
}) {
  const preferPlay = tv && open && !entered;
  return { preferPlay, requestTarget: preferPlay && laidOut ? NOW_PLAYING_PLAY : undefined };
}

/** The open TV dock covers the route behind it. */
export function nowPlayingRouteActive(tvFocus: TvFocusMode, open: boolean): boolean {
  return tvFocus === 'none' || !open;
}
