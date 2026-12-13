// The bookkeeping behind menu-key.ts, free of React Native so it can be tested: which holds are open,
// which one takes a Back press, and when tvOS's menu key must be enabled. Open controls get
// the first chance, then route history, then root fallbacks.
//
// One Menu press can reach JavaScript twice: as the native stack's removal of a pushed screen (prevented
// while Back is held, then handed to fromNavigation) and, on a host that sends it, as the hardware Back
// event. Where the player reports its Menu presses (Apple TV: the press scope's facts, menuPress), each
// press gets one disposition, by identity: every prevented press brings exactly one removal, in order, so
// each removal is the oldest recorded press without one, and each hardware event likewise. A later delivery
// of a press already handled does nothing; a distinct press is handled as itself, so a second Back is never
// taken for the first. No clock is involved. A press is recorded only when it began in the player while
// Back was held (so its removal will be prevented), and goes on its removal, its cancel or reset, or when
// the player stops reporting (forgetPresses). Deliveries no recorded press accounts for (other hosts, a
// Menu outside the player) keep the time rule below.

/** A removal this soon after Back was handled, with no press to tell it by, is that same press reaching the native stack. */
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

export function backHolds(platform: BackPlatform) {
  const held: (() => boolean)[] = [];
  const routes: (() => boolean)[] = [];
  const fallbacks: (() => boolean)[] = [];
  const unhandled: (() => boolean)[] = [];
  const count = () => held.length + routes.length + fallbacks.length + unhandled.length;
  const listeners = new Set<() => void>();
  let removeBackListener: (() => void) | undefined;
  let lastHandled = Number.NEGATIVE_INFINITY;
  let releaseTimer: unknown;
  /** Menu presses reported by the player, oldest first: whether each has had its removal (N) and its
   * hardware event (H), and whether it has been handled. */
  let presses: { id: number; removal: boolean; hardware: boolean; handled: boolean; taken: boolean }[] = [];
  const settle = () => {
    // A press with its removal is done once it also had its hardware event, or a newer press had a delivery
    // (a host without hardware events never sends one).
    presses = presses.filter((press, index) => !press.removal
      || (!press.hardware && !presses.slice(index + 1).some(later => later.removal || later.hardware)));
  };
  const changed = () => { for (const listener of listeners) listener(); };
  const run = (onBack: () => boolean) => {
    const handled = onBack();
    if (handled) {
      lastHandled = platform.now();
      platform.cancel(releaseTimer);
      releaseTimer = platform.later(changed, SAME_PRESS_MS + 10);
    }
    return handled;
  };
  const samePress = () => platform.now() - lastHandled < SAME_PRESS_MS;
  /** A press handled by its hardware event whose removal is still to come. */
  const awaiting = () => presses.some(p => p.handled && !p.removal);
  const dispatch = (handlers: readonly (() => boolean)[]) => {
    for (const handler of [...handlers].reverse()) {
      if (run(handler)) return true;
    }
    return false;
  };
  const chain = () => dispatch(held) || dispatch(routes) || dispatch(fallbacks)
    || [...unhandled].reverse().some(handler => handler());
  /** The handling of one identified press: only its first delivery runs the holds. */
  const handlePress = (press: { handled: boolean; taken: boolean }, run: () => boolean) => {
    if (press.handled) return press.taken;
    press.handled = true;
    press.taken = run();
    // An unidentified delivery soon after (one no recorded press accounts for) is still taken for this one.
    lastHandled = platform.now();
    return press.taken;
  };
  const onHardwareBack = () => {
    const press = presses.find(p => !p.hardware);
    if (!press) return chain();
    press.hardware = true;
    const result = handlePress(press, chain);
    settle();
    changed();
    return result;
  };
  return {
    hold(onBack: () => boolean, options: BackHoldOptions = {}): () => void {
      const list = options.unhandled ? unhandled : options.route ? routes : options.fallback ? fallbacks : held;
      // Use a distinct registration even if two owners share the same callback.
      const handler = () => onBack();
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
    /** An open control holds Back, a handled press's removal is still to come, or a press was just
     * handled by the time rule. */
    held: () => held.length > 0 || awaiting() || samePress(),
    /** A pushed screen's removal, prevented while Back was held. A recorded press's first delivery goes to
     * the innermost real hold; a delivery of a press already handled does nothing. Answers false when a
     * press of its own reached no hold: the screen then closes itself (exactly one pop). Without a recorded
     * press: a removal right after a handled press is that press (true); otherwise the innermost real hold
     * takes it, and false when none does. */
    fromNavigation(): boolean {
      const press = presses.find(p => !p.removal);
      if (!press) return samePress() || dispatch(held);
      press.removal = true;
      const taken = handlePress(press, () => dispatch(held));
      settle();
      changed();
      return taken;
    },
    /** The player's Menu press `id` began inside it. Recorded only while Back is held (its removal will be
     * prevented and handed here). */
    menuPress(id: number): void {
      if (!(held.length > 0 || awaiting() || samePress())) return;
      if (presses.some(p => p.id === id)) return;
      presses.push({ id, removal: false, hardware: false, handled: false, taken: false });
    },
    /** The press `id` was cancelled or reset before it was delivered (0: every press not yet removed). */
    menuGone(id: number): void {
      presses = presses.filter(p => p.removal || (id !== 0 && p.id !== id));
      changed();
    },
    /** The player stopped reporting (left the front, went away, exited): its presses are forgotten. */
    forgetPresses(): void {
      if (presses.length === 0) return;
      presses = [];
      changed();
    },
  };
}
