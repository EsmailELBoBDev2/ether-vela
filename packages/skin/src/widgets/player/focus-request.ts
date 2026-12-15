// The player's focus requests, one at a time. A control the player wants focused (the picture after Back,
// the timeline after a step) is claimed here; the claim asks the host, which grants it (the host issued its
// focus call) or, on Apple TV, declines it while a remote press that began inside the player is down,
// because moving focus then would cancel that press. A declined claim stays and asks again when the host
// reports a press ended or was cancelled. Nothing here waits on a timer: every retry follows a press fact.
//
// The latest claim wins: a newer one replaces it, and a result that comes back for a replaced or dropped
// claim is ignored. A claim is dropped when the player lets it go (the control no longer wants focus,
// focus moved elsewhere, the route lost focus, the player went away) or the app goes to the background;
// the reason is reported. A target the host does not have fails the claim. Granted means the host asked
// for focus, not that focus moved. A claim declined when no press fact ever follows stays pending (no timer
// re-asks it). A claim dropped while its request is on its way may still be granted by the host (the focus
// call is issued); its answer is then ignored here.
//
// Each claim may carry an owner (the component that made it), so a component going away releases only its
// own claim, never a newer owner's. The host's press facts are listened to from creation.
import type { FocusRequestResult, FocusTargetRef, PlayerPressFact } from '../../tv-focus';

export interface FocusRequestHost {
  /** Asks focus for the control `target` (its view `ref`). Rejects (or throws) when the host has no such
   * control. A host that answers at once returns the result, which is reported inside the claim. */
  request(target: string, ref: FocusTargetRef | null): FocusRequestResult | Promise<FocusRequestResult>;
  /** The host's press facts; a host without them never calls the listener. */
  onPressFact(listener: (fact: PlayerPressFact) => void): () => void;
  /** The app leaving the foreground. */
  onBackground?(listener: () => void): () => void;
}

export type FocusRequestOutcome = FocusRequestResult | 'failed' | 'dropped';

export interface FocusRequests {
  /** Claims focus for the control `target` (its view `ref`, for hosts that focus views), replacing any earlier claim. */
  claim(target: string, ref?: FocusTargetRef | null, owner?: object): void;
  /** Lets the current claim go (only if it is for `target`, when given). */
  drop(reason: string, target?: string): void;
  /** Lets the current claim go only if `owner` made it. */
  release(owner: object, reason: string): void;
  /** The target of the claim still waiting, or null. */
  pending(): string | null;
  /** Stops listening to the host. */
  dispose(): void;
}

export function focusRequests(host: FocusRequestHost, report?: (target: string, outcome: FocusRequestOutcome, reason?: string) => void): FocusRequests {
  let current: { target: string; ref: FocusTargetRef | null; serial: number; owner?: object } | null = null;
  let serial = 0;
  /** The serial of the request on its way, if any. */
  let asking: number | null = null;
  /** Ended or cancelled facts heard so far, and how many there were when the request on its way was sent. */
  let ends = 0;
  let endsAtAsk = 0;

  const drop = (reason: string, target?: string) => {
    if (!current || (target !== undefined && current.target !== target)) return;
    const dropped = current.target;
    current = null;
    report?.(dropped, 'dropped', reason);
  };

  // Ended, cancelled and reset facts are the moments to ask again; a press beginning is not.
  const facts = host.onPressFact(fact => {
    if (fact.phase === 'began') return;
    ends += 1;
    if (current && asking === null) ask();
  });
  const background = host.onBackground?.(() => drop('background'));
  let unsubscribe: (() => void) | null = () => { facts(); background?.(); };

  const ask = () => {
    const claim = current;
    if (!claim) return;
    asking = claim.serial;
    endsAtAsk = ends;
    const answered = (outcome: FocusRequestResult) => {
      if (asking === claim.serial) asking = null;
      if (current?.serial !== claim.serial) return;
      if (outcome === 'granted') {
        current = null;
        report?.(claim.target, 'granted');
        return;
      }
      report?.(claim.target, 'declined');
      // A press ended while this request was on its way: no later fact may come, so ask again now.
      if (ends !== endsAtAsk) ask();
    };
    const failed = () => {
      if (asking === claim.serial) asking = null;
      if (current?.serial !== claim.serial) return;
      current = null;
      report?.(claim.target, 'failed');
    };
    let result: FocusRequestResult | Promise<FocusRequestResult>;
    try {
      result = host.request(claim.target, claim.ref);
    } catch {
      failed();
      return;
    }
    // An answer given at once is reported inside the claim; its report may claim or release again.
    if (typeof result === 'string') answered(result);
    else result.then(answered, failed);
  };

  return {
    claim(target, ref = null, owner) {
      serial += 1;
      current = { target, ref, serial, owner };
      ask();
    },
    drop,
    release(owner, reason) {
      if (current?.owner === owner) drop(reason);
    },
    pending: () => current?.target ?? null,
    dispose() {
      unsubscribe?.();
      unsubscribe = null;
      current = null;
    },
  };
}

