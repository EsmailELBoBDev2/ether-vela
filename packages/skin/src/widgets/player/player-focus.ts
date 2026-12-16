// One mounted player's remote state: its focus requests (focus-request.ts) and its Back hand-off window
// (back-steps.ts), both bound to the player's scope token. The host looks a requested control up only inside
// that player's scope, and the player hears only the press facts of its own scope, so a second mounted player
// (another watch route over or under it) never answers, resets or steps for this one. Outcomes go to this
// player's own reporter. The chrome creates one as it mounts and attaches it to the host while mounted.
//
// It is also the one entry for the focus of a control the player wants (the timeline at a reveal, the
// picture as the controls hide): the widget says that it wants focus and which facts hold, and this module
// decides how the host focuses it and does it (focusWay). The widgets hold no host or way decision.
import { createContext, useContext, useEffect, useRef, useState, type RefObject } from 'react';
import { isTvFocus, playerFocusHost, reportsPressFocus, type FocusTargetRef, type PlayerFocusHost, type PlayerPressFact } from '../../tv-focus';
import { armClaims } from './claims';
import { useFocusClaim } from '../common/focus-claim';
import { timelineAskBy, timelineByRequest } from './hand-off';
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
  /** Apple TV: arms the Menu claim for this player's scope (tv-focus.ts PlayerPressClaims). The facts of the
   * generation it is answered with go to `listener`, each terminal one acknowledged after it, until that
   * generation's `disarmed` answer, which the returned function asks for: the listener stays until then, so
   * a press owned before the disarm still acts. Hosts without claims have none. */
  claims?: { arm(listener: (fact: PlayerPressFact) => void): () => void; handOff(picture: string | null): void; resolve(claim: number, id: number): void };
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
    claims: host.claims && host.onPressFact
      ? {
        arm: listener => armClaims(scope, host, listener),
        handOff: picture => host.claims?.handOff?.(scope, picture),
        resolve: (claim, id) => host.claims?.resolveHandOff?.(scope, claim, id),
      }
      : undefined,
    attach() {
      const facts = host.onPressFact?.(fact => {
        // Only facts stamped with this player's token: an untagged fact (a scope whose token is not set yet)
        // belongs to no player.
        if (fact.scope !== scope) return;
        // Claim facts go only to the player's scoped Back (PlayerPressClaims), not to its focus or steps.
        if (fact.type === 'claim') return;
        for (const listener of [...factListeners]) listener(fact);
      });
      const background = host.onBackground?.(() => { for (const listener of [...backgroundListeners]) listener(); });
      return () => { facts?.(); background?.(); };
    },
  };
}

/** The mounted player's remote state, for its timeline. */
export const PlayerRemoteContext = createContext<PlayerRemote | null>(null);

/** Set by the chrome while the picture is kept through a reveal (the fact), to its entry for asking the
 * timeline's focus from there through its hand-off (chrome.tsx), which calls this player's requests. */
export const TimelineFocusClaim = createContext<((ref: FocusTargetRef | null) => void) | null>(null);

/** How the host focuses a control the player wants, decided here and nowhere else. `request`: the host's
 * focus request through this player's requests (the host may decline it while a press is down), for a
 * control wanted from a view that stays focused, the kept picture, on a host that waits for presses (Apple
 * TV): preferred focus would not move focus off it. `prefer`: the control's preferred focus as it mounts or
 * turns preferred, the operation every host has always used for these controls otherwise; nothing is asked
 * of the host then, so no answer can come to replace or settle another request. */
export function focusWay(waits: boolean, fromKeptPicture: boolean): 'request' | 'prefer' {
  return waits && fromKeptPicture ? 'request' : 'prefer';
}

/** The timeline's focus for a reveal, from the facts: `wanted` (the chrome wants it focused, a step from the
 * remote), the picture `kept`, the host `waits` for presses. The way is taken as the reveal starts and kept
 * until it ends (timelineByRequest), so the picture going later never turns on preferred focus mid-reveal.
 * `prefer`: the timeline's preferred focus now; `ask`: the request is to be made once laid out. */
export function timelineFocusWay(previous: boolean, facts: { wanted: boolean; kept: boolean; waits: boolean }) {
  const fromKept = timelineByRequest(previous, facts.wanted, facts.kept);
  const way = focusWay(facts.waits, fromKept);
  return { fromKept, prefer: facts.wanted && way === 'prefer', ask: facts.wanted && way === 'request' };
}

/** The timeline's one focus entry: it says when it wants focus and renders its view with these props. On
 * the request way it asks once per reveal, once laid out (a request before the native view exists is
 * rejected), through the chrome's hand-off; on the preferred way the preferred prop is the operation, taken
 * once rather than held (focus-claim.ts). */
export function useTimelineFocus(ref: RefObject<FocusTargetRef | null>, wanted: boolean) {
  const remote = useContext(PlayerRemoteContext);
  const askFromKept = useContext(TimelineFocusClaim);
  const fromKept = useRef(false);
  const way = timelineFocusWay(fromKept.current, { wanted, kept: !!askFromKept, waits: remote?.waits ?? false });
  fromKept.current = way.fromKept;
  const hasTVPreferredFocus = useFocusClaim(way.prefer);
  const laidOut = useRef(false);
  const latest = useRef({ ask: way.ask, askFromKept });
  latest.current = { ask: way.ask, askFromKept };
  const [asker] = useState(() => timelineAskBy(() => latest.current.askFromKept?.(ref.current)));
  const update = () => asker.update({ preferred: latest.current.ask, laidOut: laidOut.current });
  useEffect(update, [wanted, askFromKept]);
  const remoteFocus = isTvFocus();
  return {
    hasTVPreferredFocus,
    onLayout: () => { laidOut.current = true; update(); },
    remoteFocus,
    routesPressDirections: reportsPressFocus(),
    // Keep horizontal directions on the timeline and leave up/down free for navigation.
    trackProps: remoteFocus ? { collapsable: false, trapFocusLeft: true, trapFocusRight: true } : {},
  };
}

/** The picture's focus as the controls hide (Back's claim, idle, a Skip button going): its preferred focus on
 * a host with native TV focus while `wanted`. On a host that waits for presses Back also asks it by request (the hand-off); elsewhere
 * that claim is granted at once (preferFocus) and this prop is its operation. */
export function picturePreferredFocus(wanted: boolean): boolean {
  return isTvFocus() && wanted;
}

