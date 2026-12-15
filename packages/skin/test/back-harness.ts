import { backHolds, type MenuOutcome } from '../src/back-holds';
import type { PlayerFocusHost, PlayerPressFact } from '../src/tv-focus';
import { backSteps } from '../src/widgets/player/back-steps';
import { handOff } from '../src/widgets/player/hand-off';
import { armClaims } from '../src/widgets/player/claims';

/**
 * Apple TV watch playback, wired as watch/[id].tsx, keys.ts and chrome.tsx do, against a model of the native
 * side (TVPressClaim.swift, TVPressScope.swift, the react-native-screens patch), on one injected clock.
 *
 * Native, in native order (`native.*`), mirroring TVPressClaim.swift and the dependency patches:
 * - `menuBegan(k)`, `menuEnded(k)`, `menuCancelled(k)`, `menuInterrupted(k)` (Home, sleep): a Menu press on
 *   the watch screen. It is owned when it begins while a generation is live, the stream has its emitter, the
 *   scope is in a window and the screen prevents its removal. Its scope facts go on the stream; an owned press
 *   adds its began and exactly one terminal claim fact (with `reason` and `takesMenu`), and never a removal;
 *   an arming's `disarmed` answer waits for its open presses' terminals. A press not owned gives the screen's
 *   removal when its tap completes (at its end, or when Home interrupts it). A press that ends while nothing
 *   prevents the removal is UIKit's: the route closes.
 * - `arrowBegan(k, dir)`, `arrowEnded(k)`: the scope's facts of an arrow press (origin: where focus is).
 * - `call(kind?)`: native runs the oldest pending main-queue call (arm, disarm, or the stream's `start` /
 *   `stop` when it gains its first or loses its last listener), of one kind when given.
 * - `scopeArrives()`: the scope view reaches its window (`scopeLate`).
 * - `resign()` / `resume()`: the app leaves and comes back to the foreground (Home); no press is owned or
 *   claimed while it is away.
 * JavaScript (`deliver()` the next stream item, `removal()` the next removal, `hardware()` a hardware Back,
 * `key()` a React Native key event, `grant()` / `decline()` the picture's focus answer, `leave()` the player
 * going away, `unmount()` the player and its listeners going, `dropStream()` every listener of the stream going at once (a
 * reload), `rearm()` a new player, `advance()` the clock, `background()` / `foreground()` the app with its
 * native resign and resume).
 *
 * `menuOpen`: an open player menu that takes every Back (it stays open), so no Back exits. `claims: false`:
 * a host without the claim (every press keeps the removal path). `armed: true` arms at once.
 *
 * `arrowClaim: false`: native claims no arrow (every key event pairs by order and time: the stated limit).
 *
 * `emitter: 'late'`: the stream's emitter is set by its `start` call, not before. Outputs: `takes` (Backs the
 * controls took), `exits` (the route closing itself), `pops` (the route removed), `seeks`, `navigation`,
 * `other`, and per Menu press how it acted (`acts(k)`).
 */
/** How long a disarm waits for an owned press still down before native reports it interrupted (TVPressClaim). */
export const CLAIM_WAIT_MS = 60_000;
/** The arrow window's safety close (TVArrowClaim): never the normal path, longer than any hand-off here. */
export const ARROW_SAFETY_MS = 60_000;

export function watchScreen(options: { menuOpen?: boolean; claims?: boolean; armed?: boolean; emitter?: 'ready' | 'late'; scopeLate?: boolean; arrowClaim?: boolean } = {}) {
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

  // ---- Native model (TVPressClaim.swift, TVPressScope.swift, VelaPlayerModule.swift, the screens patch) ----
  // `calls`: the main queue. JavaScript's calls (arm, disarm) and the module's observing hooks (the stream
  // gaining its first listener, `start`, or losing its last, `stop`) each run there later, in any order with
  // each other's channels (`call()` runs the oldest of one channel; `callAny(i)` a given one).
  type Press = { k: number; owned: boolean; id: number; generation: number; terminal?: string; sent: boolean; prevented: boolean;
    /** At its end: a newer generation was live (a successor player), and the route was there. */
    successor?: boolean; routeAtEnd?: boolean; endTick?: number; began?: boolean };
  type Arm = { generation: number; request: number; live: boolean };
  type Call = { kind: 'arm' | 'disarm' | 'start' | 'stop' | 'resolve'; run: () => void };
  const arms: Arm[] = [];
  const presses = new Map<number, Press>();
  let stream: PlayerPressFact[] = [];
  let removals: number[] = [];
  let calls: Call[] = [];
  let waiting: number[] = [];
  let generations = 0;
  let ids = 0;
  let emitter = options.emitter !== 'late';
  let scopeInWindow = !options.scopeLate;
  /** The app is in the foreground (UIApplication's state is active). */
  let active = true;
  /** The route's screen prevents its removal (usePreventRemove: focused, Back held or a scoped player, not
   * closing): only then does the screen's Menu recognizer exist (velaClaimsMenu). */
  const prevention = () => routeThere && !covered && (holds.held() || scopedHost.owns());
  const emit = (fact: PlayerPressFact) => { if (emitter) stream.push(fact); };
  const fact = (press: Press, phase: string, extra: Partial<PlayerPressFact> = {}): PlayerPressFact =>
    ({ id: press.id, type: 'claim', phase: phase as PlayerPressFact['phase'], origin: 'none', at: clock, scope: 'front', claim: press.generation, ...extra });
  /** The press's end with nothing preventing the removal: UIKit's own Menu handling closes the route (the
   * recognizer that would have taken the press is gone, so the responder chain gets it). */
  const nativeEnd = (press: Press) => {
    if (!routeThere) return;
    account(press.k, 'native');
    out.pops += 1; out.log.push('native-pop'); closeRoute();
  };
  /** Its one terminal report, with the owner's state and whether the screen still takes Menu; then the
   * `disarmed` answers that waited for it. With no emitter nothing is reported (`listener-stopped`). */
  const terminate = (press: Press, phase: string) => {
    if (press.terminal) return;
    press.terminal = phase;
    const arm = arms.find(a => a.generation === press.generation);
    const reason = arms.some(a => a.live && a.generation > press.generation) ? 'superseded' : arm?.live ? 'listening' : 'released';
    if (emitter) {
      press.sent = true;
      emit(fact(press, phase, { reason, takesMenu: prevention() }));
      // The arrow window: opens at an owned Menu end the player can hand off (its controls are up).
      if (phase === 'ended' && reason === 'listening' && prevention() && visible && !options.menuOpen) openArrows(press);
    }
    answerIdle();
  };
  /** `disarmed` answers held until their generation has no owned press left open. */
  let held: { request: number; generation: number; answer: PlayerPressFact }[] = [];
  const answerIdle = () => {
    const open = new Set([...presses.values()].filter(p => p.owned && !p.terminal).map(p => p.generation));
    const ready = held.filter(h => !open.has(h.generation));
    held = held.filter(h => open.has(h.generation));
    for (const h of ready) { if (emitter) emit(h.answer); else unsent.push(h.answer); }
    // retireIdle: a disarmed generation's observer goes once it has no owned press left open.
    for (let i = arms.length - 1; i >= 0; i -= 1) if (!arms[i].live && !open.has(arms[i].generation)) arms.splice(i, 1);
  };
  const attach = (request: number) => {
    if (!routeThere) { emit({ id: request, type: 'claim', phase: 'unarmed', origin: 'none', at: clock, scope: 'front' }); return; }
    generations += 1;
    arms.push({ generation: generations, request, live: true });
    emit({ id: request, type: 'claim', phase: 'armed', origin: 'none', at: clock, scope: 'front', claim: generations });
  };
  const retry = () => {
    if (!scopeInWindow || !emitter) return;
    const ready = waiting;
    waiting = [];
    for (const request of ready) attach(request);
  };
  const origins = new Map<number, string>();
  /** The arrow window (TVArrowClaim): arrows begun on the watch screen while it is open are claimed, and React
   * Native's key events for them come as identified facts. Opened by an owned Menu end (named by its
   * generation and id); closed when focus lands on the picture (`native.focusLands`), when the shared code
   * resolves that hand-off (a `resolve` call naming it), when its generation is disarmed, the stream stops,
   * the scope leaves its window (the route covered or gone), or by its safety (never in these runs). */
  let arrowWindow: { generation: number; id: number } | null = null;
  let arrowSafety: unknown;
  const closeArrows = () => { arrowWindow = null; cancel(arrowSafety); };
  const openArrows = (press: Press) => {
    cancel(arrowSafety);
    arrowWindow = { generation: press.generation, id: press.id };
    arrowSafety = later(closeArrows, ARROW_SAFETY_MS);
  };
  const live = (generation: number) => arms.some(a => a.live && a.generation === generation);
  const arrowsOpen = () => !!arrowWindow && emitter && live(arrowWindow.generation) && routeThere && !covered;
  /** Claimed arrows, with the generation whose window took them (by press object and began, natively). */
  const claimedArrows = new Map<number, number>();
  /** Claimed arrows' key facts that wait for their press's end (React Native publishes after the end). */
  const ended = new Set<number>();
  const pendingKeys = new Map<number, PlayerPressFact[]>();
  const redirected: number[] = [];
  const native = {
    menuBegan(k: number) {
      const arm = [...arms].reverse().find(a => a.live);
      const owned = !!arm && emitter && active && scopeInWindow && prevention();
      const press: Press = { k, owned, id: owned ? ++ids : 0, generation: owned ? arm!.generation : 0, sent: false, prevented: prevention(), began: true };
      presses.set(k, press);
      // The claim's fact comes before the scope's (the order in the simulator traces).
      if (owned) emit(fact(press, 'began'));
      emit({ id: 100 + k, type: 'menu', phase: 'began', origin: 'player-close', at: clock, scope: 'front' });
    },
    /** A Menu press a recognizer asked about (its record is made) that never reaches the scope's began, and
     * never ends (UIKit dropped it). */
    menuAsked(k: number) {
      const arm = [...arms].reverse().find(a => a.live);
      const owned = !!arm && emitter && active && scopeInWindow && prevention();
      presses.set(k, { k, owned, id: owned ? ++ids : 0, generation: owned ? arm!.generation : 0, sent: false, prevented: prevention() });
    },
    menuEnded(k: number) {
      const press = presses.get(k)!;
      press.successor = press.owned && arms.some(a => a.live && a.generation > press.generation);
      press.routeAtEnd = routeThere;
      press.endTick = ++ticks;
      const scopeEnded = () => emit({ id: 100 + k, type: 'menu', phase: 'ended', origin: 'player-close', at: clock, scope: 'front' });
      // Nothing prevents the removal now: the screen's recognizer is gone and UIKit takes the press (the
      // claim still reports an owned press as it does). The claim's fact comes before the scope's.
      if (!prevention()) {
        if (press.owned) terminate(press, 'ended'); else press.terminal = 'ended';
        scopeEnded();
        nativeEnd(press);
        return;
      }
      if (press.owned) terminate(press, 'ended');
      else { press.terminal = 'ended'; removals.push(k); }
      scopeEnded();
    },
    /** A press whose screen tap was cancelled (an arrow pressed while Menu is down): the screen sends no removal
     * for it, and nothing sends one in its place (a press not owned does nothing then: a stated limit). */
    menuEndedTapCancelled(k: number) {
      const press = presses.get(k)!;
      press.successor = press.owned && arms.some(a => a.live && a.generation > press.generation);
      press.routeAtEnd = routeThere;
      press.endTick = ++ticks;
      emit({ id: 100 + k, type: 'menu', phase: 'ended', origin: 'player-close', at: clock, scope: 'front' });
      if (!prevention()) { if (press.owned) terminate(press, 'ended'); else press.terminal = 'ended'; nativeEnd(press); return; }
      if (press.owned) terminate(press, 'ended');
      else press.terminal = 'ended';
    },
    menuCancelled(k: number) {
      const press = presses.get(k)!;
      emit({ id: 100 + k, type: 'menu', phase: 'cancelled', origin: 'player-close', at: clock, scope: 'front' });
      if (press.owned) terminate(press, 'cancelled'); else press.terminal = 'cancelled';
    },
    /** Home or sleep during the press: the screen's tap still completes (seen on the simulator). */
    menuInterrupted(k: number) {
      const press = presses.get(k)!;
      emit({ id: 100 + k, type: 'menu', phase: 'cancelled', origin: 'player-close', at: clock, scope: 'front' });
      if (press.owned) terminate(press, 'interrupted');
      else { press.terminal = 'interrupted'; if (prevention()) removals.push(k); }
    },
    /** `where`: a control (default: Close while the controls are up), or `elsewhere`: on another page (the
     * route left), where the scope reports nothing. */
    arrowBegan(k: number, dir: 1 | -1, where?: string) {
      // Only on the player's own screen (the press's responder is there), while its generation listens.
      const claimed = options.arrowClaim !== false && active && arrowsOpen() && where !== 'elsewhere';
      if (claimed) claimedArrows.set(k, arrowWindow!.generation); else claimedArrows.delete(k);
      if (where === 'elsewhere') { origins.set(k, 'elsewhere'); return; }
      const origin = where ?? (visible ? 'player-close' : 'player-stage-input');
      origins.set(k, origin);
      emit({ id: k, type: dir === 1 ? 'right' : 'left', phase: 'began', origin, at: clock, scope: 'front', ...(claimed ? { claimed: true } : {}) });
    },
    /** Focus lands (UIKit's focus update): on the picture it closes the arrow window. */
    focusLands(target: 'picture' | 'other') { if (target === 'picture') closeArrows(); },
    arrowWindowOpen: () => arrowsOpen(),
    arrowEnded(k: number, dir: 1 | -1) {
      if (origins.get(k) === 'elsewhere') { ended.add(k); for (const f of pendingKeys.get(k) ?? []) emit(f); pendingKeys.delete(k); return; }
      emit({ id: k, type: dir === 1 ? 'right' : 'left', phase: 'ended', origin: origins.get(k) ?? 'player-close', at: clock, scope: 'front' });
      ended.add(k);
      for (const f of pendingKeys.get(k) ?? []) emit(f);
      pendingKeys.delete(k);
    },
    origin: (k: number) => origins.get(k),
    /** Native runs the oldest pending call (of `kind`, when given). */
    call(kind?: Call['kind']) {
      const i = kind ? calls.findIndex(c => c.kind === kind) : 0;
      if (i < 0 || !calls.length) return;
      const [next] = calls.splice(i, 1);
      next.run();
    },
    pendingCalls: (kind?: Call['kind']) => calls.filter(c => !kind || c.kind === kind).length,
    /** The player's scope view reached its window. */
    scopeArrives() { scopeInWindow = true; retry(); },
    /** The app resigns active (Home, sleep): the ledger interrupts every owned press still open (UIKit may
     * never end it), the arrow window closes and the arrows it claimed are revoked. */
    resign() {
      active = false;
      for (const press of presses.values()) if (press.owned && !press.terminal) terminate(press, 'interrupted');
      closeArrows();
      // Arrows claimed before are revoked: their later key events are React Native's again.
      claimedArrows.clear();
    },
    resume() { active = true; },
    /** Owned Menu presses with no terminal yet (the ledger keeps their records). */
    openOwned: () => [...presses.values()].filter(p => p.owned && !p.terminal).length,
    /** Generations whose observer is still on the screen: armed, or disarmed with an owned press still open. */
    observers: () => arms.length,
    /** React Native key events that went to the player as identified facts. */
    redirects: () => redirected.length,
    presses: () => [...presses.values()],
    pendingStream: () => stream.length,
    pendingRemovals: () => removals.length,
    /** JavaScript's listeners of the fact stream. */
    listeners: () => listeners.size,
  };

  // ---- JavaScript ----
  const listeners = new Set<(fact: PlayerPressFact) => void>();
  /** The module's last-listener stop (VelaPlayerModule emitterGone, then the ledger's): every generation
   * retires, open owned presses are interrupted, the arrow window closes and its claims are revoked. */
  const stop = () => {
    emitter = false;
    waiting = [];
    unsent = [];
    held = [];
    for (const arm of arms) arm.live = false;
    // Nobody can hear an owned press any more: each one still open is closed now (interrupted, unreported), so
    // no record keeps its generation's observer waiting for an end UIKit may never send.
    for (const press of presses.values()) if (press.owned && !press.terminal) terminate(press, 'interrupted');
    closeArrows();
    claimedArrows.clear();
    answerIdle();
  };
  /** `disarmed` answers given while there was no emitter, sent when it comes. */
  let unsent: PlayerPressFact[] = [];
  const host: PlayerFocusHost = {
    requestFocus: () => 'granted',
    onPressFact(listener) {
      if (!listeners.size) calls.push({ kind: 'start', run: () => { emitter = true; for (const f of unsent.splice(0)) emit(f); retry(); } });
      listeners.add(listener);
      return () => {
        if (!listeners.delete(listener) || listeners.size) return;
        calls.push({ kind: 'stop', run: stop });
      };
    },
    claims: options.claims === false ? undefined : {
      arm: (_scope, request) => calls.push({ kind: 'arm', run: () => {
        if (!scopeInWindow || !emitter) { waiting.push(request); return; }
        attach(request);
      } }),
      disarm: (scope, request) => calls.push({ kind: 'disarm', run: () => {
        waiting = waiting.filter(r => r !== request);
        const arm = arms.find(a => a.live && a.request === request);
        if (arm) {
          arm.live = false;
          if (arrowWindow?.generation === arm.generation) closeArrows();
          // Its presses: one that never began is dropped now; one still down gets CLAIM_WAIT_MS to end.
          for (const press of presses.values()) {
            if (press.owned && press.generation === arm.generation && !press.terminal && !press.began) press.terminal = 'dropped';
          }
          const generation = arm.generation;
          later(() => {
            for (const press of presses.values()) {
              if (press.owned && press.generation === generation && !press.terminal) terminate(press, 'interrupted');
            }
          }, CLAIM_WAIT_MS);
        }
        const answer: PlayerPressFact = { id: request, type: 'claim', phase: 'disarmed', origin: 'none', at: clock, scope, claim: arm?.generation ?? 0 };
        held.push({ request, generation: arm?.generation ?? 0, answer });
        answerIdle();
      } }),
    },
  };
  // Per Menu press, how it acted: by its fact, its removal, a hardware Back, or UIKit closing the route.
  const acts = new Map<number, string[]>();
  /** The press whose act closed the route, and removals that did not act (with the path they met). */
  let closer: number | undefined;
  const absorbed = new Map<number, 'base' | 'scoped'>();
  const account = (k: number, how: string) => {
    acts.set(k, [...(acts.get(k) ?? []), covered ? `${how} while covered` : how]);
    if (!routeThere && closer === undefined) closer = k;
  };
  const idToPress = (generation: number, id: number) => [...presses.values()].find(p => p.owned && p.generation === generation && p.id === id)?.k;
  // player-focus.ts: the scope facts reach the player while attached; the claim facts go to the arming only.
  const scopeListeners = new Set<(fact: PlayerPressFact) => void>();
  let detach = host.onPressFact!(fact => {
    if (fact.scope !== 'front' || fact.type === 'claim') return;
    for (const listener of [...scopeListeners]) listener(fact);
  });
  if (options.emitter !== 'late') calls = calls.filter(c => c.kind !== 'start');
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
  // keys.ts: the shared code resolves a hand-off, naming the owned Menu press bound to it.
  steps.onResolve(named => {
    out.resolves.push(`${named.claim}:${named.id}`);
    calls.push({ kind: 'resolve', run: () => { if (arrowWindow?.generation === named.claim && arrowWindow.id === named.id) closeArrows(); } });
  });
  const out = { takes: 0, exits: 0, pops: 0, seeks: [] as number[], navigation: [] as string[], other: [] as string[], elsewhere: [] as string[], routed: [] as string[], resolves: [] as string[], log: [] as string[], acted: [] as string[] };
  let visible = true;
  let routeThere = true;
  /** A page pushed over the watch route: its host is closed (not focused), nothing prevents its removal. */
  let covered = false;
  let coveredTick: number | undefined;
  let ticks = 0;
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
  function dispositions() { return out.takes + out.exits + out.pops; }
  /** The player may step (keys.ts backStepReadiness): false while Info or a menu is open. */
  let eligible = true;
  const take = () => { if (routeThere) for (const d of steps.takeSteps(eligible, !visible)) { out.seeks.push(d); out.log.push(`step:${d}`); } };
  const leave = () => {
    disarm?.();
    disarm = undefined;
    player?.release();
    player = null;
  };
  const closeRoute = () => { closeArrows(); routeThere = false; closeHost(); release?.(); release = null; leave(); steps.reset(); detach(); detach = () => {}; };
  closeHost = scopedHost.open(() => { out.exits += 1; out.log.push('exit'); closeRoute(); });
  let registered = 0;
  /** Owned presses whose fact reached their player after a replacement registered (named drop). */
  const superseded = new Set<number>();
  const arm = () => {
    // keys.ts: register, then arm; the claim facts reach the player by generation (player-focus.ts).
    const mine = scopedHost.player('front');
    registered += 1;
    const registration = registered;
    player = mine;
    disarm = remote.claims?.arm(fact => {
      const opened = fact.phase === 'ended' && fact.reason === 'listening' && fact.takesMenu !== false ? { claim: fact.claim ?? 0, id: fact.id } : undefined;
      const before = dispositions();
      if (fact.phase === 'ended' && registered !== registration) {
        const k = idToPress(fact.claim ?? 0, fact.id);
        if (k !== undefined) superseded.add(k);
      }
      const outcome: MenuOutcome = mine.owned(fact);
      const k = idToPress(fact.claim ?? 0, fact.id);
      if (k !== undefined && dispositions() > before) account(k, 'fact');
      if (fact.phase === 'ended' || fact.phase === 'cancelled' || fact.phase === 'interrupted') out.acted.push(`${fact.id}:${fact.phase}:${outcome}`);
      if (outcome !== 'none') { if (opened) steps.bind(opened); steps.menuActed(opened); }
      take();
    });
  };
  arm();
  if (options.armed) { native.call('arm'); deliverAll(); }
  const route = (event: { eventType: string; eventKeyAction?: number; focus?: string }) => {
    if (!routeThere) return;
    if (event.eventType !== 'left' && event.eventType !== 'right') { out.other.push(event.eventType); return; }
    if (event.eventKeyAction !== 1) return;
    out.routed.push(`${event.eventType}@${event.focus ?? ''}`);
    const dir = event.eventType === 'right' ? 1 : -1;
    if (event.focus ? event.focus === 'player-stage-input' : !visible) { out.seeks.push(dir); out.log.push(`seek:${dir}`); } else { out.navigation.push(event.eventType); out.log.push(`nav:${event.eventType}`); }
  };
  steps.onRelease(route);
  remote.onPressFact(fact => {
    if (!routeThere) return;
    if (fact.phase === 'key') steps.redirected({ eventType: fact.type, eventKeyAction: fact.keyAction, focus: fact.origin }, fact.id);
    else steps.fact(fact, visible);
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
    const k = removals.shift()!;
    if (!routeThere) return;
    const before = dispositions();
    const path = scopedHost.owns() ? 'scoped' : 'base';
    if (!holds.held() && !scopedHost.owns()) { out.pops += 1; out.log.push('pop'); closeRoute(); }
    else if (holds.fromNavigation(true) === 'pass') { out.pops += 1; out.log.push('pop'); closeRoute(); }
    if (dispositions() > before) account(k, 'removal'); else absorbed.set(k, path);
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
  /** A second player registers on the same host and arms, overlapping this one; returns its leaving. */
  const overlap = () => {
    const other = scopedHost.player('front');
    const disarmOther = remote.claims?.arm(fact => {
      const outcome = other.owned(fact);
      if (fact.phase === 'ended') out.acted.push(`other:${fact.id}:${outcome}`);
    });
    return () => { disarmOther?.(); other.release(); };
  };
  return {
    native, deliver, overlap, deliverAll, removal, hardware, advance, leave, rearm: arm,
    /** The player unmounts: it leaves, and its listeners on the stream go (the last one stops the stream). */
    unmount() { leave(); detach(); detach = () => {}; },
    /** Every listener of the stream goes at once, with the claim's arming still waiting for its answer (a
     * reload): the module's last-listener stop follows. */
    dropStream() {
      if (!listeners.size) return;
      listeners.clear();
      calls.push({ kind: 'stop', run: stop });
    },
    /** The app goes to the background (keys.ts resets the steps) and native resigns active. */
    background() { native.resign(); steps.reset(); },
    foreground() { native.resume(); },
    /** A page is pushed over the route (its scoped host closes; the player stays mounted). */
    cover() { if (!routeThere) return; covered = true; coveredTick = ++ticks; closeArrows(); closeHost(); leave(); },
    /** The route was covered after this press ended (the named drop: its fact finds the host closed). */
    superseded: (k: number) => superseded.has(k),
    coveredAfter: (k: number) => coveredTick !== undefined && (presses.get(k)?.endTick ?? Infinity) < coveredTick,
    /** Per Menu press key, how it acted (`fact`, `removal`, `native`). */
    acts: (k: number) => acts.get(k) ?? [],
    closer: () => closer,
    absorbed: (k: number) => absorbed.get(k),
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
    /** React Native's key event for arrow press `press` (when given): redirected into the stream as an
     * identified fact when the press was claimed. */
    key: (eventType: string, focus = 'player-close', eventKeyAction = 1, press?: number) => {
      // A claimed press's events are redirected only while the stream has its emitter and the generation
      // that took it still listens; otherwise React Native publishes them.
      const redirect = press !== undefined && claimedArrows.has(press) && emitter && active && live(claimedArrows.get(press)!);
      if (redirect) redirected.push(press);
      if (press !== undefined && origins.get(press) === 'elsewhere' && !redirect) {
        // Another page's own Left or Right: React Native publishes it there.
        if (eventKeyAction === 1) out.elsewhere.push(eventType);
        return;
      }
      if (redirect) {
        const f: PlayerPressFact = { id: press, type: eventType, phase: 'key', origin: focus, keyAction: eventKeyAction, at: clock, scope: 'front' };
        // A tap's event is published at its end; a long press's first (action 0) while it is down.
        if (ended.has(press) || eventKeyAction === 0) emit(f); else pendingKeys.set(press, [...(pendingKeys.get(press) ?? []), f]);
        return;
      }
      if (!routeThere) return;
      const event = { eventType, eventKeyAction, focus };
      if (!steps.swallows(event)) route(event);
    },
    grant: () => answer('granted'),
    /** Info opens (the player may not step while it is open). */
    openInfo() { eligible = false; take(); },
    /** The chrome's hand-off ends otherwise (chrome.tsx: an interrupt). */
    abandon() { if (routeThere) { steps.abandoned(); take(); } },
    /** The controls come back (a press, playback state): keys.ts sees `visible`. */
    showControls() { if (!routeThere) return; visible = true; steps.controlsShown(); take(); },
    decline: () => answer('declined'),
    out, visible: () => visible, routeThere: () => routeThere,
    /** Every Back disposition: taken by the controls, the route exiting, or the route removed. */
    dispositions,
  };
}
