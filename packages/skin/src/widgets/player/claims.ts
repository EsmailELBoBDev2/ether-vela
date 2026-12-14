// A player's arming of the Menu claim (tv-focus.ts PlayerPressClaims), free of React Native so it can be
// tested: one request number per arming, the facts of the generation it is answered with, each terminal fact
// acknowledged, and the listener kept until that arming's `disarmed` answer.
import type { PlayerFocusHost, PlayerPressFact } from '../../tv-focus';

let claimRequests = 0;
/** One arming of the claim (PlayerRemote.claims): its answers carry its own request number. */
export function armClaims(scope: string, host: PlayerFocusHost, listener: (fact: PlayerPressFact) => void): () => void {
  const { claims, onPressFact } = host;
  if (!claims || !onPressFact) return () => {};
  claimRequests += 1;
  const request = claimRequests;
  let generation = 0;
  let disarming = false;
  let done = false;
  const stop = onPressFact(fact => {
    if (done || fact.scope !== scope || fact.type !== 'claim') return;
    const answer = fact.phase === 'armed' || fact.phase === 'unarmed' || fact.phase === 'disarmed';
    if (answer) {
      if (fact.id !== request) return;
      if (fact.phase === 'armed') generation = fact.claim ?? 0;
      listener(fact);
      if (fact.phase === 'disarmed') { done = true; stop(); }
      return;
    }
    if (!generation || fact.claim !== generation) return;
    listener(fact);
    if (fact.phase === 'ended' || fact.phase === 'cancelled' || fact.phase === 'interrupted') claims.ack(generation, fact.id);
  });
  claims.arm(scope, request);
  return () => {
    if (disarming) return;
    disarming = true;
    claims.disarm(scope, request);
  };
}
