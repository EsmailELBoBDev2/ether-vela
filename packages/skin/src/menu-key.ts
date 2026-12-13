// Back on a remote while something closable is open. Guided TV hosts send Back to
// BackHandler always. System-focus TVs (tvOS) send their Menu button to the app (and so to
// BackHandler) only while the menu key is enabled; otherwise Menu leaves the screen. Each open
// menu, drawer or player menu holds the key while it is open, and the key goes back to the system
// when none is.
//
// A pushed screen (the watch route) is also popped by the native stack on tvOS's Menu, whatever
// JavaScript does with the press. Such a screen asks `useBackHeld()` and prevents its removal
// while Back is held, handing the removal to `backFromNavigation()`.
//
// A fallback hold (a section's root on tvOS, which goes to Vela's Home as guided TV Back does)
// takes the press only when nothing else open holds it, whatever order the holds were made in, and
// is not "held" for the pushed screens above it.
import { useSyncExternalStore } from 'react';
import { BackHandler, Platform, TVEventControl } from 'react-native';
import { backHolds, playerMenuPresses, type BackDelivery, type BackHoldOptions, type NavigationOutcome, type PlayerMenuFacts } from './back-holds';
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
 * `unhandled` callback. `delivery.identified`: the press is one the player recorded (back-holds.ts).
 */
export function holdBack(onBack: (delivery: BackDelivery) => boolean, options: BackHoldOptions = {}): () => void {
  if (Platform.OS === 'web') return () => undefined;
  return holds.hold(onBack, options);
}

/** Whether something open holds Back now. */
export function useBackHeld(): boolean {
  return useSyncExternalStore(holds.subscribe, holds.held, () => false);
}

/** The removals a Back press makes: the native stack's pop on Menu (POP, seen in every capture) and a go-back.
 * Any other prevented action (REPLACE, NAVIGATE, a reset) is never taken for a press. */
const BACK_ACTIONS = new Set(['POP', 'GO_BACK']);

/** A screen's removal was prevented while Back was held: unless its press was already handled (tvOS's Menu
 * can reach both), it closes the innermost open thing, as Back would. `close`: a press of the player's own
 * reached nothing that took it, so the screen closes itself; `dropped`: an unidentified removal (another
 * press, a programmatic one) nothing took, which leaves the screen as it is. */
export function backFromNavigation(prevented?: { data?: { action?: { type?: string; payload?: unknown; source?: string } } }): NavigationOutcome {
  const action = prevented?.data?.action;
  const outcome = holds.fromNavigation(BACK_ACTIONS.has(action?.type ?? ''));
  if (REMOTE_TRACE) {
    traceRemoteEntry({ src: 'js-nav', type: action?.type ?? null, payload: action?.payload ?? null, source: action?.source ?? null, outcome });
  }
  return outcome;
}

/** A mounted player reports its Menu presses (Apple TV press facts) so each Back is told apart by its press,
 * not by time (back-holds.ts), by its own scope. Returns `active` (in front or not) and the teardown. */
export function hearMenuPresses(player: PlayerMenuFacts, owns: () => boolean) {
  return playerMenuPresses(holds, player, owns);
}
