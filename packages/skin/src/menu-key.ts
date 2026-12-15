// Back on a remote while something closable is open. Guided TV hosts send Back to
// BackHandler always. System-focus TVs (tvOS) send their Menu button to the app (and so to
// BackHandler) only while the menu key is enabled; otherwise Menu leaves the screen. Each open
// menu, drawer or player menu holds the key while it is open, and the key goes back to the system
// when none is.
//
// A pushed screen (the watch route) is also popped by the native stack on tvOS's Menu, whatever
// JavaScript does with the press. Such a screen asks `useBackHeld()` and prevents its removal
// while Back is held, handing the removal to `backFromNavigation()`. While it hosts a player that
// reports its presses (Apple TV), it prevents its removal throughout playback instead: the Menu
// presses its player owns act from their claim facts, and any other removal acts as a Back of its own
// (`useScopedBackHost`, back-holds.ts).
//
// A fallback hold (a section's root on tvOS, which goes to Vela's Home as guided TV Back does)
// takes the press only when nothing else open holds it, whatever order the holds were made in, and
// is not "held" for the pushed screens above it.
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BackHandler, Platform, TVEventControl } from 'react-native';
import { backHolds, type BackDelivery, type BackHoldOptions, type MenuOutcome, type NavigationOutcome, type OwnedFact, type ScopedHost, type ScopedPlayer } from './back-holds';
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

/** Whether something open holds Back now, without the window after a handled press that
 * `useBackHeld` adds for the native stack. For keys that only an open control should take. */
export function useBackHolding(): boolean {
  return useSyncExternalStore(holds.subscribe, holds.holding, () => false);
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

/** Whether this screen's host owns Back now: the screen then prevents its removal throughout playback. */
export function useScopedBack(host: ScopedHost | null): boolean {
  return useSyncExternalStore(holds.subscribe, () => host?.owns() ?? false, () => false);
}

const ScopedBackContext = createContext<ScopedHost | null>(null);
/** Gives a screen's scoped-Back host (useScopedBackHost) to the players it hosts. */
export const ScopedBackProvider = ScopedBackContext.Provider;

/** This screen's host for the scoped path (back-holds.ts), open while `canHost` (focused, not closing, not
 * the root of its stack); it closes itself with `exit`. None on the web. */
export function useScopedBackHost(canHost: boolean, exit: () => void): ScopedHost | null {
  const [host] = useState(() => (Platform.OS === 'web' ? null : holds.host()));
  const exitRef = useRef(exit);
  exitRef.current = exit;
  useEffect(() => (host && canHost ? host.open(() => exitRef.current()) : undefined), [host, canHost]);
  return host;
}

/** Whether a scoped-Back host is open (its screen focused and not closing). */
export function useScopedHostOpen(host: ScopedHost | null): boolean {
  return useSyncExternalStore(holds.subscribe, () => host?.isOpen() ?? false, () => false);
}

/** The scoped-Back host of the screen this player is in, if any. */
export function useScopedBackParent(): ScopedHost | null {
  return useContext(ScopedBackContext);
}

/** A claim fact of a Menu press the player's generation owns (back-holds.ts): an ended one acts once. */
export function scopedOwnedFact(player: ScopedPlayer, fact: OwnedFact): MenuOutcome {
  const outcome = player.owned(fact);
  if (REMOTE_TRACE) traceRemoteEntry({ src: 'js-menu', id: fact.id, claim: fact.claim ?? 0, phase: fact.phase, outcome });
  return outcome;
}
