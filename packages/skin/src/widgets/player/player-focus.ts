// The player's one set of focus requests (focus-request.ts) on this host's request and press facts
// (tv-focus.ts), dropped when the host says the app left the foreground. Created by the first caller (the player's chrome,
// as it mounts, so press facts are heard from then on). Outcome listeners subscribe and unsubscribe on their own.
import { createContext } from 'react';
import { playerFocusHost, type FocusTargetRef } from '../../tv-focus';
import { focusRequests, type FocusRequestOutcome, type FocusRequests } from './focus-request';

type Reporter = (target: string, outcome: FocusRequestOutcome, reason?: string) => void;
const reporters = new Set<Reporter>();
let shared: FocusRequests | null = null;

/** Hears every outcome of the player's focus requests until the returned function is called. */
export function onPlayerFocusOutcome(listener: Reporter): () => void {
  reporters.add(listener);
  return () => { reporters.delete(listener); };
}

export function playerFocusRequests(): FocusRequests {
  if (!shared) {
    shared = focusRequests({
      request: (target, ref) => playerFocusHost().requestFocus(target, ref),
      onPressFact: listener => playerFocusHost().onPressFact?.(listener) ?? (() => {}),
      onBackground: listener => playerFocusHost().onBackground?.(listener) ?? (() => {}),
    }, (target, outcome, reason) => reporters.forEach(reporter => reporter(target, outcome, reason)));
  }
  return shared;
}

/** Set by the chrome while the timeline's focus is to be asked for through the guarded request (a reveal
 * from the kept picture on a host with press facts) rather than as the timeline's preferred focus: the
 * timeline calls it with its view once laid out. */
export const TimelineFocusClaim = createContext<((ref: FocusTargetRef | null) => void) | null>(null);
