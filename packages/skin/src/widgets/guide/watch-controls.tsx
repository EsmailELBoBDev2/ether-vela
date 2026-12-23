// Live watch, for the player chrome: the surface that keeps listings fresh while a
// channel plays. What the viewer is told about delivery is live-notices.ts; the
// player bar draws both inline with its other controls (widgets/player/live).
// The keys themselves are watch-keys.ts, so they can be tested without this surface.
import { useLiveSurface } from './live';

export { liveWatchKey } from './watch-keys';

/** Keeps live watch's surface open (clock, listings, flicking) while the watch screen is focused. */
export function useLiveWatch(focused: boolean): void {
  useLiveSurface('watch', focused);
}
