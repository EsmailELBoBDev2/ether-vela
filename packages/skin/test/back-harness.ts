import { backHolds, type MenuOutcome } from '../src/back-holds';
import type { PlayerFocusHost, PlayerPressFact } from '../src/tv-focus';
import { backSteps } from '../src/widgets/player/back-steps';
import { handOff } from '../src/widgets/player/hand-off';
import { armClaims } from '../src/widgets/player/claims';

/**
 * Apple TV watch playback, wired as watch/[id].tsx, keys.ts and chrome.tsx do, against a model of the native
 * side (TVPressClaim.swift, TVPressScope.swift, the react-native-screens patch), on one injected clock.
 *
 * Native, in native order (`native.*`):
 * - `menuBegan(k)`, `menuEnded(k)`, `menuCancelled(k)`, `menuInterrupted(k)` (Home, sleep): a Menu press on
 *   the watch screen. It is owned when it begins while a generation is armed, the stream has a listener and
 *   the screen is there. Its scope facts go on the stream (to the steps, as keys.ts sends them); an owned
 *   press adds its claim facts. A press not owned gives the screen's removal when its tap completes (at its
 *   end, or when Home interrupts it); an owned press never does, unless it ends where nobody can hear it
 *   (disarmed, or the stream lost its listener first): then the removal, on its own screen only.
 * - `arrowBegan(k, dir)`, `arrowEnded(k)`: the scope's facts of an arrow press (origin: where focus is).
 * - `call()`: native runs the oldest call JavaScript made (arm, disarm, ack).
 * - `listenerGone()`: the stream's last listener left (a reload): every generation retires.
 * JavaScript (`deliver()` the next stream item, `removal()` the next removal, `hardware()` a hardware Back,
 * `key()` a React Native key event, `grant()` / `decline()` the picture's focus answer, `leave()` the player
 * going away, `advance()` the clock).
 *
 * `menuOpen`: an open player menu that takes every Back (it stays open), so no Back exits. `claims: false`:
 * a host without the claim (every press keeps the removal path). `armed: true` arms at once.
 *
 * Outputs: `takes` (Backs the controls took), `exits` (the route closing itself), `pops` (the route removed by
 * a removal nothing prevented), `seeks`, `navigation`, `other`, and per Menu press what JavaScript did.
 */
export function watchScreen(options: { menuOpen?: boolean; claims?: boolean; armed?: boolean } = {}) {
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

  // ---- Native model ----
  type Press = { k: number; owned: boolean; id: number; generation: number; terminal?: string; sent: boolean; acked: boolean; removals: number };
  type Arm = { generation: number; request: number; live: boolean };
  const arms: Arm[] = [];
  const presses = new Map<number, Press>();
  let stream: PlayerPressFact[] = [];
  let removals: number[] = [];
  let calls: (() => void)[] = [];
  let generations = 0;
  let ids = 0;
  let listening = false;
  let screenThere = true;
  const emit = (fact: PlayerPressFact) => { if (listening) stream.push(fact); };
  const fallback = (press: Press) => {
    if (!screenThere) return;
    press.removals += 1;
    removals.push(press.k);
  };
  const terminate = (press: Press, phase: string) => {
    if (!press.owned || press.terminal) return;
    press.terminal = phase;
    const arm = arms.find(a => a.generation === press.generation);
    if (arm?.live && listening) {
      press.sent = true;
      emit({ id: press.id, type: 'claim', phase: phase as PlayerPressFact['phase'], origin: 'none', at: clock, scope: 'front', claim: press.generation });
    } else if (phase === 'ended') fallback(press);
  };
  const origins = new Map<number, string>();
  const native = {
    menuBegan(k: number) {
      const arm = [...arms].reverse().find(a => a.live);
      const owned = !!arm && listening && screenThere;
      const press: Press = { k, owned, id: owned ? ++ids : 0, generation: owned ? arm.generation : 0, sent: false, acked: false, removals: 0 };
      presses.set(k, press);
      emit({ id: 100 + k, type: 'menu', phase: 'began', origin: 'player-close', at: clock, scope: 'front' });
      if (owned) emit({ id: press.id, type: 'claim', phase: 'began', origin: 'none', at: clock, scope: 'front', claim: press.generation });
    },
    menuEnded(k: number) {
      const press = presses.get(k)!;
      emit({ id: 100 + k, type: 'menu', phase: 'ended', origin: 'player-close', at: clock, scope: 'front' });
      if (press.owned) terminate(press, 'ended');
      else if (screenThere) { press.removals += 1; removals.push(k); }
    },
    /** A press not owned whose removal never comes (a stray: the screen sends none). */
    menuEndedWithoutRemoval(k: number) {
      emit({ id: 100 + k, type: 'menu', phase: 'ended', origin: 'player-close', at: clock, scope: 'front' });
    },
    menuCancelled(k: number) {
      const press = presses.get(k)!;
      emit({ id: 100 + k, type: 'menu', phase: 'cancelled', origin: 'player-close', at: clock, scope: 'front' });
      if (press.owned) terminate(press, 'cancelled');
    },
    /** Home or sleep during the press: the screen's tap still completes (seen on the simulator). */
    menuInterrupted(k: number) {
      const press = presses.get(k)!;
      emit({ id: 100 + k, type: 'menu', phase: 'cancelled', origin: 'player-close', at: clock, scope: 'front' });
      if (press.owned) terminate(press, 'interrupted');
      else if (screenThere) { press.removals += 1; removals.push(k); }
    },
    arrowBegan(k: number, dir: 1 | -1) {
      const origin = visible ? 'player-close' : 'player-stage-input';
      origins.set(k, origin);
      emit({ id: k, type: dir === 1 ? 'right' : 'left', phase: 'began', origin, at: clock, scope: 'front' });
    },
    arrowEnded(k: number, dir: 1 | -1) {
      emit({ id: k, type: dir === 1 ? 'right' : 'left', phase: 'ended', origin: origins.get(k) ?? 'player-close', at: clock, scope: 'front' });
    },
    origin: (k: number) => origins.get(k),
    call() { const next = calls.shift(); next?.(); },
    pendingCalls: () => calls.length,
    listenerGone() {
      listening = false;
      for (const arm of arms) arm.live = false;
      for (const press of presses.values()) {
        if (press.owned && press.terminal === 'ended' && press.sent && !press.acked) { press.acked = true; fallback(press); }
      }
    },
    presses: () => [...presses.values()],
    pendingStream: () => stream.length,
    pendingRemovals: () => removals.length,
  };

  // ---- JavaScript ----
  const listeners = new Set<(fact: PlayerPressFact) => void>();
  const host: PlayerFocusHost = {
    requestFocus: () => 'granted',
    onPressFact(listener) {
      listeners.add(listener);
      listening = true;
      return () => { listeners.delete(listener); listening = listeners.size > 0; };
    },
    claims: options.claims === false ? undefined : {
      arm: (scope, request) => calls.push(() => {
        if (!screenThere) { emit({ id: request, type: 'claim', phase: 'unarmed', origin: 'none', at: clock, scope }); return; }
        generations += 1;
        arms.push({ generation: generations, request, live: true });
        emit({ id: request, type: 'claim', phase: 'armed', origin: 'none', at: clock, scope, claim: generations });
      }),
      disarm: (scope, request) => calls.push(() => {
        const arm = arms.find(a => a.live && a.request === request);
        if (arm) arm.live = false;
        emit({ id: request, type: 'claim', phase: 'disarmed', origin: 'none', at: clock, scope, claim: arm?.generation ?? 0 });
      }),
      // Acknowledgements only matter when the stream loses its listener (a reload, not modelled here).
      ack: (generation, id) => {
        for (const press of presses.values()) if (press.generation === generation && press.id === id) press.acked = true;
      },
    },
  };
  // player-focus.ts: the scope facts reach the player while attached; the claim facts go to the arming only.
  const scopeListeners = new Set<(fact: PlayerPressFact) => void>();
  const detach = host.onPressFact!(fact => {
    if (fact.scope !== 'front' || fact.type === 'claim') return;
    for (const listener of [...scopeListeners]) listener(fact);
  });
  const remote = {
    onPressFact: (listener: (fact: PlayerPressFact) => void) => { scopeListeners.add(listener); },
    claims: host.claims ? { arm: (listener: (fact: PlayerPressFact) => void) => armClaims('front', host, listener) } : undefined,
  };
  const backListeners = new Set<() => boolean>();
  const holds = backHolds({
    listen: handler => { backListeners.add(handler); return () => { backListeners.delete(handler); }; },
    now: () => clock, later, cancel,
  });
  const steps = backSteps({ later, cancel });
  const out = { takes: 0, exits: 0, pops: 0, seeks: [] as number[], navigation: [] as string[], other: [] as string[], log: [] as string[], acted: [] as string[] };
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
  if (options.menuOpen) holds.hold(() => { out.takes += 1; out.log.push('hold:menu'); return true; });
  const scopedHost = holds.host();
  let closeHost = () => {};
  let player: ReturnType<typeof scopedHost.player> | null = null;
  let disarm: (() => void) | undefined;
  const take = () => { if (routeThere) for (const d of steps.takeSteps(true, !visible)) { out.seeks.push(d); out.log.push(`step:${d}`); } };
  const leave = () => {
    disarm?.();
    disarm = undefined;
    player?.release();
    player = null;
  };
  const closeRoute = () => { routeThere = false; screenThere = false; closeHost(); release?.(); release = null; leave(); steps.reset(); detach(); };
  closeHost = scopedHost.open(() => { out.exits += 1; out.log.push('exit'); closeRoute(); });
  const arm = () => {
    // keys.ts: register, then arm; the claim facts reach the player by generation (player-focus.ts).
    const mine = scopedHost.player('front');
    player = mine;
    disarm = remote.claims?.arm(fact => {
      const outcome: MenuOutcome = mine.owned(fact);
      if (fact.phase === 'ended' || fact.phase === 'cancelled' || fact.phase === 'interrupted') out.acted.push(`${fact.id}:${fact.phase}:${outcome}`);
      if (outcome !== 'none') steps.menuActed();
      take();
    });
  };
  arm();
  if (options.armed) { native.call(); deliverAll(); }
  const route = (event: { eventType: string; eventKeyAction?: number; focus?: string }) => {
    if (!routeThere) return;
    if (event.eventType !== 'left' && event.eventType !== 'right') { out.other.push(event.eventType); return; }
    if (event.eventKeyAction !== 1) return;
    const dir = event.eventType === 'right' ? 1 : -1;
    if (event.focus ? event.focus === 'player-stage-input' : !visible) { out.seeks.push(dir); out.log.push(`seek:${dir}`); } else { out.navigation.push(event.eventType); out.log.push(`nav:${event.eventType}`); }
  };
  steps.onRelease(route);
  remote.onPressFact(fact => {
    if (!routeThere) return;
    steps.fact(fact, visible);
    take();
  });
  /** The next stream item reaches JavaScript (the module sends it to every listener). */
  function deliver() {
    const fact = stream.shift();
    if (!fact) return;
    for (const listener of [...listeners]) listener(fact);
  }
  function deliverAll() { while (stream.length) deliver(); }
  /** The next removal of the route reaches JavaScript (a POP). */
  const removal = () => {
    if (!removals.length) return;
    removals.shift();
    if (!routeThere) return;
    if (!holds.held() && !scopedHost.owns()) { out.pops += 1; out.log.push('pop'); closeRoute(); return; }
    if (holds.fromNavigation(true) === 'pass') { out.pops += 1; out.log.push('pop'); closeRoute(); }
  };
  /** A hardware Back no listener took: React Native's default goes back, a removal that is no POP. */
  const hardware = () => {
    if (!routeThere) return;
    if ([...backListeners].reverse().some(handler => handler())) return;
    if (!holds.held() && !scopedHost.owns()) { out.pops += 1; out.log.push('pop'); closeRoute(); return; }
    if (holds.fromNavigation(false) === 'pass') { out.pops += 1; out.log.push('pop'); closeRoute(); }
  };
  const answer = (outcome: 'declined' | 'granted') => {
    if (!routeThere) return;
    const step = handOff(state, { type: 'outcome', target: 'player-stage-input', outcome });
    state = { hiding: step.hiding };
    if (step.hide) { steps.granted(); visible = false; release?.(); release = null; out.log.push('granted'); }
    take();
  };
  return {
    native, deliver, deliverAll, removal, hardware, advance, leave, rearm: arm,
    /** Native and JavaScript catch up, one step at a time (`spacing` ms apart): every call runs and
     * everything sent arrives. */
    settle(spacing = 0) {
      for (let i = 0; i < 200 && (calls.length || stream.length || removals.length); i += 1) {
        if (calls.length) native.call();
        else if (stream.length) deliverAll();
        else removal();
        advance(spacing);
      }
    },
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
