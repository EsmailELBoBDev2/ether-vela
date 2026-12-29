// Whether the app's launch ident still covers the screen. A host with an ident holds the launch
// while it plays and settles it as the ident dissolves; the sign-in stage waits for that, so its
// own entrance (the sail drawing, the wordmark written) is seen rather than played underneath.
// A host without an ident never holds it: everything waiting on it starts at once.
import { createContext, useSyncExternalStore } from 'react';

/** The host releases input and opening focus when its launch cover leaves. */
export const LaunchInteractive = createContext(true);

let held = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

/** The ident is up: entrances wait. Call while rendering the cover, before its children mount. */
export function holdLaunch(): void {
  if (held) return;
  held = true;
  notify();
}

/** The ident is dissolving: entrances may play. */
export function settleLaunch(): void {
  if (!held) return;
  held = false;
  notify();
}

export function launchSettled(): boolean {
  return !held;
}

export function useLaunchSettled(): boolean {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => listeners.delete(listener); },
    launchSettled,
    launchSettled,
  );
}

let undrawn = 0;

/** A page's data is here but its first drawing is not. The ident stays up meanwhile, so nobody sees
 * the page's stand-in between the two. Returns the release. */
export function holdForDrawing(): () => void {
  undrawn += 1;
  notify();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    undrawn -= 1;
    notify();
  };
}

export function pageDrawn(): boolean {
  return undrawn === 0;
}

export function usePageDrawn(): boolean {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => listeners.delete(listener); },
    pageDrawn,
    pageDrawn,
  );
}
