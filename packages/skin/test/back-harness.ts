import { backHolds, type MenuOutcome } from '../src/back-holds';
import { backSteps } from '../src/widgets/player/back-steps';
import { handOff } from '../src/widgets/player/hand-off';
import type { PlayerPressFact } from '../src/tv-focus';

/**
 * Apple TV watch playback wired as watch/[id].tsx, keys.ts and chrome.tsx do, on one injected clock: the
 * route's scoped-Back host with its player, the controls' Back hold (the hand-off to the picture), the
 * step window, and the picture's focus answers. Routing is simulated: a key event the window does not
 * swallow is a seek when it came from the picture (or, naming no focus, with the controls hidden), and
 * navigation otherwise.
 *
 * Inputs: `fact` (the scope's press facts, Menu ones also go to the scoped Back as keys.ts sends them),
 * `N` (the native stack's removal of the route, a POP), `H` (a hardware Back event), `key` (a React Native
 * key event), `grant` / `decline` (the picture's focus answer), `advance` (the clock).
 *
 * `menuOpen`: an open player menu that takes every Back (it stays open), so no Back exits.
 *
 * Outputs: `takes` (Backs the controls took), `exits` (the route closing itself), `pops` (the route removed
 * by a removal nothing prevented), `seeks`, `navigation`, `other` (non-arrow key events routed).
 */
export function watchPlayer(options: { facts?: boolean; menuOpen?: boolean } = {}) {
  let clock = 0;
  let timers: { at: number; fire: () => void }[] = [];
  const later = (fire: () => void, ms: number) => { const timer = { at: clock + ms, fire }; timers.push(timer); return timer; };
  const cancel = (timer: unknown) => { timers = timers.filter(t => t !== timer); };
  const advance = (ms: number) => {
    const until = clock + ms;
    for (;;) {
      const due = timers.filter(t => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers = timers.filter(t => t !== due);
      clock = due.at;
      due.fire();
    }
    clock = until;
  };
  const listeners = new Set<() => boolean>();
  const holds = backHolds({
    listen: handler => { listeners.add(handler); return () => { listeners.delete(handler); }; },
    now: () => clock, later, cancel,
  });
  const steps = backSteps({ later, cancel });
  const out = { takes: 0, exits: 0, pops: 0, seeks: [] as number[], navigation: [] as string[], other: [] as string[], log: [] as string[] };
  let visible = true;
  let routeThere = true;
  let state = { hiding: false };
  let release: (() => void) | null = holds.hold(delivery => {
    const step = handOff(state, { type: 'back', laidOut: true, waits: true, identified: delivery.identified });
    state = { hiding: step.hiding };
    if (step.exit) { out.log.push('hold:exit'); return false; }
    if (step.hide) { visible = false; release?.(); release = null; }
    if (step.hiding) steps.handOffBegan();
    out.takes += 1;
    out.log.push(step.hide ? 'hold:hide' : 'hold:hand-off');
    return true;
  });
  // A player menu that is open takes every Back (closing it here counts, and it stays open).
  if (options.menuOpen) holds.hold(() => { out.takes += 1; out.log.push('hold:menu'); return true; });
  const host = holds.host();
  let closeHost = () => {};
  const leave = () => { routeThere = false; closeHost(); release?.(); release = null; steps.reset(); };
  closeHost = host.open(() => { out.exits += 1; out.log.push('exit'); leave(); });
  const scoped = options.facts === false ? null : host.player('front');
  const take = () => { if (routeThere) for (const d of steps.takeSteps(true, !visible)) { out.seeks.push(d); out.log.push(`step:${d}`); } };
  const route = (event: { eventType: string; eventKeyAction?: number; focus?: string }) => {
    if (!routeThere) return;
    if (event.eventType !== 'left' && event.eventType !== 'right') { out.other.push(event.eventType); return; }
    if (event.eventKeyAction !== 1) return;
    const dir = event.eventType === 'right' ? 1 : -1;
    // keys.ts routes by the focus a key event names (a control: navigation, the picture: a step).
    if (event.focus ? event.focus === 'player-stage-input' : !visible) { out.seeks.push(dir); out.log.push(`seek:${dir}`); } else { out.navigation.push(event.eventType); out.log.push(`nav:${event.eventType}`); }
  };
  steps.onRelease(route);
  const fact = (id: number, type: string, phase: PlayerPressFact['phase'], origin = 'player-close') => {
    if (!routeThere || !scoped) return;
    steps.fact({ id, type, phase, origin, at: clock }, visible);
    let outcome: MenuOutcome = 'none';
    if (type === 'menu' && phase === 'began') scoped.began(id);
    else if (type === 'menu' && phase === 'ended') outcome = scoped.completed(id);
    else if ((type === 'menu' || id === 0) && (phase === 'cancelled' || phase === 'reset')) outcome = scoped.lost(id, phase);
    if (outcome !== 'none') steps.menuActed();
    take();
  };
  const N = () => {
    if (!routeThere) return;
    if (!holds.held() && !host.owns()) { out.pops += 1; out.log.push('pop'); leave(); return; }
    if (holds.fromNavigation(true) === 'pass') { out.pops += 1; out.log.push('pop'); leave(); }
  };
  /** A hardware Back no listener took: React Native's default goes back, a removal that is no POP. */
  const H = () => {
    if (!routeThere) return;
    if ([...listeners].reverse().some(handler => handler())) return;
    if (!holds.held() && !host.owns()) { out.pops += 1; out.log.push('pop'); leave(); return; }
    if (holds.fromNavigation(false) === 'pass') { out.pops += 1; out.log.push('pop'); leave(); }
  };
  const answer = (outcome: 'declined' | 'granted') => {
    if (!routeThere) return;
    const step = handOff(state, { type: 'outcome', target: 'player-stage-input', outcome });
    state = { hiding: step.hiding };
    if (step.hide) { steps.granted(); visible = false; release?.(); release = null; out.log.push('granted'); }
    take();
  };
  return {
    fact, N, H, advance,
    key: (eventType: string, focus = 'player-close', eventKeyAction = 1) => {
      if (!routeThere) return;
      const event = { eventType, eventKeyAction, focus };
      if (!steps.swallows(event)) route(event);
    },
    grant: () => answer('granted'),
    decline: () => answer('declined'),
    out, visible: () => visible, routeThere: () => routeThere,
    /** Every Back disposition: taken by the controls, the route exiting, or the route removed. */
    dispositions: () => out.takes + out.exits + out.pops,
  };
}
