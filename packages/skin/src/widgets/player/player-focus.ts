// One mounted player's remote state: its focus requests (focus-request.ts) and its Back hand-off window
// (back-steps.ts), both bound to the player's scope token. The host looks a requested control up only inside
// that player's scope, and the player hears only the press facts of its own scope, so a second mounted player
// (another watch route over or under it) never answers, resets or steps for this one. Outcomes go to this
// player's own reporter. The chrome creates one as it mounts and attaches it to the host while mounted.
import { createContext } from 'react';
import { playerFocusHost, type FocusTargetRef, type PlayerFocusHost, type PlayerPressFact } from '../../tv-focus';
import { backSteps, type BackSteps } from './back-steps';
import { focusRequests, type FocusRequestOutcome, type FocusRequests } from './focus-request';

export type PlayerFocusReport = (target: string, outcome: FocusRequestOutcome, reason?: string) => void;

export interface PlayerRemote {
  /** The token this player gives its host Scope. */
  scope: string;
  /** The host waits for presses (it reports press facts, Apple TV): its focus requests may be declined, and
   * the hand-offs wait for their answers. Otherwise it grants at once (preferFocus). */
  waits: boolean;
  requests: FocusRequests;
  steps: BackSteps;
  /** This player's press facts (its own scope only, while attached), until the returned function is called. */
  onPressFact(listener: (fact: PlayerPressFact) => void): () => void;
  /** The app leaving the foreground (while attached), until the returned function is called. */
  onBackground(listener: () => void): () => void;
  /** Hears the host for this player until the returned function is called; again after that, as often as
   * the chrome's effect runs. Listeners above stay through it. */
  attach(): () => void;
}

export function playerRemote(scope: string, report: PlayerFocusReport, host: PlayerFocusHost = playerFocusHost()): PlayerRemote {
  const factListeners = new Set<(fact: PlayerPressFact) => void>();
  const backgroundListeners = new Set<() => void>();
  const onPressFact = (listener: (fact: PlayerPressFact) => void) => {
    factListeners.add(listener);
    return () => { factListeners.delete(listener); };
  };
  const onBackground = (listener: () => void) => {
    backgroundListeners.add(listener);
    return () => { backgroundListeners.delete(listener); };
  };
  const requests = focusRequests({
    request: (target, ref) => host.requestFocus(target, ref, scope),
    onPressFact,
    onBackground,
  }, report);
  return {
    scope,
    waits: host.onPressFact !== undefined,
    requests,
    steps: backSteps(),
    onPressFact,
    onBackground,
    attach() {
      const facts = host.onPressFact?.(fact => {
        // Only facts stamped with this player's token: an untagged fact (a scope whose token is not set yet)
        // belongs to no player.
        if (fact.scope !== scope) return;
        for (const listener of [...factListeners]) listener(fact);
      });
      const background = host.onBackground?.(() => { for (const listener of [...backgroundListeners]) listener(); });
      return () => { facts?.(); background?.(); };
    },
  };
}

/** The mounted player's remote state, for its timeline. */
export const PlayerRemoteContext = createContext<PlayerRemote | null>(null);

/** Set by the chrome while the timeline's focus is to be asked for through the guarded request (a reveal
 * from the kept picture on a host with press facts) rather than as the timeline's preferred focus: the
 * timeline calls it with its view once laid out. */
export const TimelineFocusClaim = createContext<((ref: FocusTargetRef | null) => void) | null>(null);
