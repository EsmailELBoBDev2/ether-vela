import { useEffect, useSyncExternalStore } from 'react';
import { fullscreenHost } from '@vela/player-api';

function subscribe(update: () => void) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  window.addEventListener('vela:fullscreen', update);
  document.addEventListener('fullscreenchange', update);
  return () => {
    window.removeEventListener('vela:fullscreen', update);
    document.removeEventListener('fullscreenchange', update);
  };
}

const inactive = () => false;

export function togglePlayerFullscreen() {
  // A browser may refuse the request (for example, after user activation expires).
  // Fullscreen is independent of playback, and the next press can retry.
  try { void Promise.resolve(fullscreenHost()?.toggle()).catch(() => {}); } catch {}
}

/** `yields`: another Escape owner on the player takes the key first while it is set. */
export function usePlayerFullscreen(focused: boolean, yields?: { readonly current: boolean }) {
  const active = useSyncExternalStore(subscribe, () => fullscreenHost()?.getActive() ?? false, inactive);
  useEffect(() => {
    if (!active || !focused || typeof window === 'undefined') return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || yields?.current || !fullscreenHost()?.getActive()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) togglePlayerFullscreen();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [active, focused]);
  return { active, available: !!fullscreenHost() };
}
