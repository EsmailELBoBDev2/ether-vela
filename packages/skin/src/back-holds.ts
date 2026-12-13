// The bookkeeping behind menu-key.ts, free of React Native so it can be tested: which holds are open,
// which one takes a Back press, and when tvOS's menu key must be enabled. Open controls get
// the first chance, then route history, then root fallbacks.
//
// One Menu press can reach JavaScript twice: as the native stack's removal of a pushed screen (prevented
// while Back is held, then handed to fromNavigation) and, on a host that sends it, as the hardware Back
// event. Where the player reports its Menu presses (Apple TV: the press scope's facts, menuPress), the two
// deliveries are paired with presses by count, not by a carried identity (a removal carries no press): each
// prevented press brings one removal, in order, so a removal is the oldest recorded press without one, and a
// hardware event likewise. Each recorded press is handled once, by its first delivery, and only by the open
// controls (`held`); a later delivery of it does nothing. Its removal carries out its outcome: when no hold
// took it, the screen closes itself (exactly one pop). Its hardware event is always consumed, so it never
// falls through to the router as well. No clock is involved. A press is recorded only when it began in the
// player while Back was held (so its removal will be prevented), and goes on its removal, its cancel or
// reset, or when its player stops reporting (forgetPresses, by the player's scope: another player's presses
// stay). Deliveries no recorded press accounts for (other hosts, a Menu outside the player, a programmatic
// removal) keep the time rule below and never close the screen; the holds are told such a delivery is not
// identified, so it is never taken for a distinct press.
//
// Limits: a press handled by its hardware event whose removal never comes stays recorded and takes the next
// removal as its own (never observed: no hardware Back event reached JavaScript on the tvOS 26.5 simulator).

/** A delivery this soon after Back was handled, with no press to tell it by, is that same press reaching JavaScript again. */
export const SAME_PRESS_MS = 600;

export interface BackPlatform {
  /** Adds a Back listener (BackHandler's `hardwareBackPress`); returns its removal. */
  listen(handler: () => boolean): () => void;
  /** tvOS: Menu reaches the app only while enabled. */
  menuKey?(enabled: boolean): void;
  now(): number;
  later(fire: () => void, ms: number): unknown;
  cancel(timer: unknown): void;
}

export interface BackHoldOptions {
  fallback?: boolean;
  /** A route pop takes precedence over root fallbacks and yields to open overlays. */
  route?: boolean;
  /** The host's last chance to handle Back before the platform default. */
  unhandled?: boolean;
}

/** What a hold is told about the Back it is asked to take: whether it is a recorded press of the player's
 * (identified), so a distinct second press can be told from the first press arriving again. */
export interface BackDelivery {
  identified: boolean;
}

/** A prevented removal's outcome: a hold took it (or it was a press already handled), the screen closes itself
 * (a recorded press no hold took), or nothing (an unidentified removal no hold took: dropped, as before). */
export type NavigationOutcome = 'taken' | 'close' | 'dropped';

type Handler = (delivery: BackDelivery) => boolean;
const IDENTIFIED: BackDelivery = { identified: true };
const UNIDENTIFIED: BackDelivery = { identified: false };

export function backHolds(platform: BackPlatform) {
  const held: Handler[] = [];
  const routes: Handler[] = [];
  const fallbacks: Handler[] = [];
  const unhandled: Handler[] = [];
  const count = () => held.length + routes.length + fallbacks.length + unhandled.length;
  const listeners = new Set<() => void>();
  let removeBackListener: (() => void) | undefined;
  let lastHandled = Number.NEGATIVE_INFINITY;
  let releaseTimer: unknown;
  /** Menu presses reported by players, oldest first, with the scope of the player each began in: whether each
   * has had its removal (N) and its hardware event (H), and whether it has been handled. */
  let presses: { id: number; scope: string; removal: boolean; hardware: boolean; handled: boolean; taken: boolean }[] = [];
  const settle = () => {
    // A press with its removal is done once it also had its hardware event, or a newer press had a delivery
    // (a host without hardware events never sends one).
    presses = presses.filter((press, index) => !press.removal
      || (!press.hardware && !presses.slice(index + 1).some(later => later.removal || later.hardware)));
  };
  const changed = () => { for (const listener of listeners) listener(); };
  const run = (onBack: Handler, delivery: BackDelivery) => {
    const handled = onBack(delivery);
    if (handled) {
      lastHandled = platform.now();
      platform.cancel(releaseTimer);
      releaseTimer = platform.later(changed, SAME_PRESS_MS + 10);
    }
    return handled;
  };
  const samePress = () => platform.now() - lastHandled < SAME_PRESS_MS;
  /** When an unidentified removal was last taken by a hold: a hardware event right after it is that press. */
  let lastRemovalTaken = Number.NEGATIVE_INFINITY;
  const dispatch = (handlers: readonly Handler[], delivery: BackDelivery) => {
    for (const handler of [...handlers].reverse()) {
      if (run(handler, delivery)) return true;
    }
    return false;
  };
  const chain = () => dispatch(held, UNIDENTIFIED) || dispatch(routes, UNIDENTIFIED) || dispatch(fallbacks, UNIDENTIFIED)
    || [...unhandled].reverse().some(handler => handler(UNIDENTIFIED));
  /** One recorded press: its first delivery offers it to the open controls; a later one repeats the outcome. */
  const handlePress = (press: { handled: boolean; taken: boolean }) => {
    if (!press.handled) {
      press.handled = true;
      press.taken = dispatch(held, IDENTIFIED);
    }
    return press.taken;
  };
  const onHardwareBack = () => {
    const press = presses.find(p => !p.hardware);
    // Unidentified: right after a removal a hold took it is that press again (tvOS sends both for one Menu);
    // otherwise every hold may take it (a quick second Back on a host that sends only this event is its own).
    if (!press) return platform.now() - lastRemovalTaken < SAME_PRESS_MS || chain();
    press.hardware = true;
    handlePress(press);
    settle();
    changed();
    // Consumed either way: when no hold took the press, its removal closes the screen (fromNavigation).
    return true;
  };
  return {
    hold(onBack: Handler, options: BackHoldOptions = {}): () => void {
      const list = options.unhandled ? unhandled : options.route ? routes : options.fallback ? fallbacks : held;
      // Use a distinct registration even if two owners share the same callback.
      const handler: Handler = delivery => onBack(delivery);
      list.push(handler);
      if (count() === 1) {
        removeBackListener = platform.listen(onHardwareBack);
        platform.menuKey?.(true);
      }
      changed();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        list.splice(list.indexOf(handler), 1);
        if (count() === 0) {
          removeBackListener?.();
          removeBackListener = undefined;
          platform.menuKey?.(false);
        }
        changed();
      };
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** An open control holds Back, or a press was just handled (the time rule). */
    held: () => held.length > 0 || samePress(),
    /** A pushed screen's removal, prevented while Back was held. A recorded press (the oldest without its
     * removal) is offered to the open controls once, by its first delivery: `taken` when one took it, `close`
     * when none did, so the screen closes itself (exactly one pop). Without a recorded press: right after a
     * handled press it is that press (`taken`); otherwise the innermost open control may take it, and
     * `dropped` when none does (the screen stays, as before). `back`: the removal is a pop (the native stack's
     * on Menu, or a go-back); any other action (a replace, a navigate) is handled as one without a press. */
    fromNavigation(back = true): NavigationOutcome {
      // Only a back removal (a pop) can be a press's; any other (a replace, a navigate) is never paired.
      const press = back ? presses.find(p => !p.removal) : undefined;
      if (!press) {
        if (samePress()) return 'taken';
        if (!dispatch(held, UNIDENTIFIED)) return 'dropped';
        lastRemovalTaken = platform.now();
        return 'taken';
      }
      press.removal = true;
      const taken = handlePress(press);
      settle();
      changed();
      return taken ? 'taken' : 'close';
    },
    /** The Menu press `id` began inside the player whose scope is `scope`. Recorded only while Back is held
     * (its removal will be prevented and handed here). */
    menuPress(id: number, scope: string): void {
      if (!held.length && !samePress()) return;
      if (presses.some(p => p.id === id && p.scope === scope)) return;
      presses.push({ id, scope, removal: false, hardware: false, handled: false, taken: false });
    },
    /** The press `id` of the player `scope` was cancelled or reset before it was delivered (0: every press of
     * that player not yet removed). */
    menuGone(id: number, scope: string): void {
      presses = presses.filter(p => p.removal || p.scope !== scope || (id !== 0 && p.id !== id));
      changed();
    },
    /** The player `scope` stopped reporting (left the front, went away, exited): its presses are forgotten;
     * another player's stay. */
    forgetPresses(scope: string): void {
      if (!presses.some(p => p.scope === scope)) return;
      presses = presses.filter(p => p.scope !== scope);
      changed();
    },
  };
}

export type BackHolds = ReturnType<typeof backHolds>;

/** The press facts of one player, as its keys hear them (keys.ts): only facts of the player in front count. */
export interface PlayerMenuFacts {
  scope: string;
  onPressFact(listener: (fact: { id: number; type: string; phase: string }) => void): () => void;
  onBackground(listener: () => void): () => void;
}

/** A player's part in the press ledger, for as long as it is mounted: its Menu presses are recorded while it is
 * in front (`owns`), a cancel or reset drops them, and backgrounding, leaving the front (`active(false)`) or
 * going away forgets them. Everything is by its own scope, so another player mounting, leaving the front or
 * going away never touches this one's presses. Returns `active` and the teardown. */
export function playerMenuPresses(ledger: Pick<BackHolds, 'menuPress' | 'menuGone' | 'forgetPresses'>, player: PlayerMenuFacts, owns: () => boolean) {
  const forget = () => ledger.forgetPresses(player.scope);
  const facts = player.onPressFact(fact => {
    if (!owns()) return;
    // A reset (id 0) may be any press, a Menu among them.
    if (fact.type !== 'menu' && fact.phase !== 'reset') return;
    if (fact.phase === 'began') ledger.menuPress(fact.id, player.scope);
    else if (fact.phase !== 'ended') ledger.menuGone(fact.id, player.scope);
  });
  const background = player.onBackground(forget);
  return {
    active(active: boolean) { if (!active) forget(); },
    stop() { facts(); background(); forget(); },
  };
}
