// Back on a remote while something closable is open. Guided TV hosts send Back to
// BackHandler always. System-focus TVs (tvOS) send their Menu button to the app (and so to
// BackHandler) only while the menu key is enabled; otherwise Menu leaves the screen. Each open
// menu, drawer or player menu holds the key while it is open, and the key goes back to the system
// when none is.
//
// A pushed screen (the watch route) is also popped by the native stack on tvOS's Menu, whatever
// JavaScript does with the press. Such a screen asks `useBackHeld()` and prevents its removal
// while Back is held, handing the removal to `backFromNavigation()`. While it hosts a player that
// reports its presses (Apple TV), it prevents its removal throughout playback instead, and the
// player's completed Menu presses act (`useScopedBack`, back-holds.ts).
//
// A fallback hold (a section's root on tvOS, which goes to Vela's Home as guided TV Back does)
// takes the press only when nothing else open holds it, whatever order the holds were made in, and
// is not "held" for the pushed screens above it.
import { useSyncExternalStore } from 'react';
import { BackHandler, Platform, TVEventControl } from 'react-native';
import { backHolds, type BackDelivery, type BackHoldOptions, type MenuOutcome, type NavigationOutcome } from './back-holds';
import { systemTvFocus } from './tv-focus';
import { REMOTE_TRACE, traceRemoteEntry } from './widgets/player/remote-trace';

const holds = backHolds({
  listen(handler) {
    const subscription = BackHandler.addEventListener('hardwareBackPress', REMOTE_TRACE ? () => {
      traceRemoteEntry({ src: 'js-hw' });
      return handler();
    } : handler);
    return () => subscription.remove();
  },
  menuKey(enabled) {
    if (!systemTvFocus()) return;
    if (enabled) TVEventControl?.enableTVMenuKey();
    else TVEventControl?.disableTVMenuKey();
  },
  now: () => Date.now(),
  later: (fire, ms) => setTimeout(fire, ms),
  cancel: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
});

/**
 * While held, Back (Menu on tvOS) runs `onBack` first; it answers whether it handled the press. A
 * `route` hold runs after transient controls decline. A `fallback` hold runs before the host’s
 * `unhandled` callback. `delivery.identified`: a completed Menu press of the scoped player (back-holds.ts).
 */
export function holdBack(onBack: (delivery: BackDelivery) => boolean, options: BackHoldOptions = {}): () => void {
  if (Platform.OS === 'web') return () => undefined;
  return holds.hold(onBack, options);
}

/** Whether something open holds Back now. */
export function useBackHeld(): boolean {
  return useSyncExternalStore(holds.subscribe, holds.held, () => false);
}

/** A screen's removal was prevented (while Back was held, or while a scoped player owns Back): `taken` when
 * it was handled (an open control took it, it was a press already handled, or it was the native stack's
 * removal for a scoped Menu press, whose fact acts instead), `dropped` when nothing took it (the screen
 * stays, as before), `pass` when it is no Back and only the scoped path prevented it (the screen lets it
 * through). Only the native stack's pop on Menu (POP, seen in every capture) is taken for a press's removal. */
export function backFromNavigation(prevented?: { data?: { action?: { type?: string; payload?: unknown; source?: string } } }): NavigationOutcome {
  const action = prevented?.data?.action;
  const outcome = holds.fromNavigation(action?.type === 'POP');
  if (REMOTE_TRACE) {
    traceRemoteEntry({ src: 'js-nav', type: action?.type ?? null, payload: action?.payload ?? null, source: action?.source ?? null, outcome });
  }
  return outcome;
}

/** Whether a scoped player owns Back now: its screen then prevents its removal throughout playback. */
export function useScopedBack(): boolean {
  return useSyncExternalStore(holds.subscribe, holds.scoped, () => false);
}

/** A screen that hosts players and closes itself with `exit` (the watch route over a page), while it can
 * (focused, not closing, not the root of its stack). Returns its release. */
export function hostScopedBack(exit: () => void): () => void {
  if (Platform.OS === 'web') return () => undefined;
  return holds.screen(exit);
}

/** A player in front whose host reports its presses owns Back by its scope while a screen hosts it
 * (back-holds.ts). `removal` hears each native removal consumed for it. Returns its release. */
export function ownScopedBack(scope: string, removal?: () => void): () => void {
  if (Platform.OS === 'web') return () => undefined;
  return holds.player(scope, removal);
}

/** The player `scope`'s Menu press `id` completed: on the scoped path it is offered once to the open
 * controls, and the screen exits when none takes it. */
export function completeMenuPress(scope: string, id: number): MenuOutcome {
  const outcome = holds.menuCompleted(scope, id);
  if (REMOTE_TRACE && outcome !== 'none') traceRemoteEntry({ src: 'js-menu', id, outcome });
  return outcome;
}
