// The bookkeeping behind menu-key.ts, free of React Native so it can be tested: which holds are open,
// which one takes a Back press, and when tvOS's menu key must be enabled. Open controls get
// the first chance, then route history, then root fallbacks.
//
// The scoped path (Apple TV watch playback). A screen that can close itself (the watch route, pushed over
// another page) opens a host while it can; the player it hosts registers with that host (an explicit
// association, never the newest of two separate lists) while it is in front on a host that reports its
// presses. The screen prevents its removal throughout, and tvOS's menu key stays disabled.
//
// Which channel a Menu press takes is decided natively when it begins (the claim, tv-focus.ts
// PlayerPressClaims), never here. A press the player's armed generation owns reaches JavaScript only as
// that generation's claim facts: its `ended` acts once (offered to the open controls, `held`, and the screen
// exits, once, when none takes it); `cancelled` and `interrupted` never act. Those facts are taken by their
// generation whatever the host's state now, since native sent no removal for that press. Any other press
// reaches the scoped path as the screen's removal or a hardware Back, and acts at once the same way. The
// one case left to time: a press that is not owned can reach JavaScript both ways (its removal and its
// hardware event, either order), so a removal and a hardware Back within SAME_PRESS_MS of each other act
// once. Two removals, or two hardware events, are two presses.
//
// Everywhere else (hosts without press facts, a player not in front, a watch route at the root of its stack)
// Back keeps the time rule below: a removal or hardware event this soon after a handled press is that press.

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

/** What a hold is told about the Back it is asked to take: whether it is a completed press of the scoped
 * player (identified), so a distinct second press can be told from the first press arriving again. */
export interface BackDelivery {
  identified: boolean;
}

/** A prevented removal's outcome: a hold took it (or it was a press already handled, or a scoped Menu press's
 * removal, consumed), nothing took it (dropped: the screen stays, as before), or it is no Back and the screen
 * was prevented only for the scoped path (pass: the screen lets it through). */
export type NavigationOutcome = 'taken' | 'dropped' | 'pass';

/** A completed scoped Menu press: a hold took it, none did and the screen exits, or it is not one to act on
 * (no scoped player, another scope, already handled, or the screen already exiting). */
export type MenuOutcome = 'taken' | 'exit' | 'none';

type Handler = (delivery: BackDelivery) => boolean;
const IDENTIFIED: BackDelivery = { identified: true };
const UNIDENTIFIED: BackDelivery = { identified: false };

interface Player { scope: string; registration: number }
interface Host {
  exit: () => void;
  open: boolean;
  exiting: boolean;
  players: Player[];
  /** The last removal or hardware Back on this host's scoped path, for the same-press pairing. */
  unowned: { kind: 'removal' | 'hardware'; at: number } | null;
  /** Players registered on this host so far (each player's place in that order). */
  registered: number;
}

/** A claim fact of the player's own armed generation (type `claim`, tv-focus.ts PlayerPressClaims). */
export interface OwnedFact { id: number; phase: string; claim?: number; reason?: string; takesMenu?: boolean }

/** A player's part in the scoped path, from its host (back-holds.ts header). */
export interface ScopedPlayer {
  /** A fact of a Menu press its armed generation owns: `ended` acts once (the open controls first, the
   * screen exits when none takes it) while the host is open, after `release` too, until the generation's
   * `disarmed` answer; on a host that is not open (a page pushed over it, or the screen closing), or while
   * a player registered after it is still registered (a replacement or an overlapping player, whose holds
   * and route it must not act on; once that one leaves, its own presses act again), or
   * when native reports it `superseded` or not taken by its screen (UIKit handled it), it does nothing.
   * `began`, `cancelled` and `interrupted` never act. */
  owned(fact: OwnedFact): MenuOutcome;
  release(): void;
}

/** A screen's host for the scoped path: open while the screen can close itself with `exit`. */
export interface ScopedHost {
  open(exit: () => void): () => void;
  /** Whether this host is the scoped owner now (open, with a player in front that reports its presses). */
  owns(): boolean;
  /** Whether this host is open (its screen focused and not closing). */
  isOpen(): boolean;
  player(scope: string): ScopedPlayer;
}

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
  /** Open hosts, in the order they opened; the newest with a player is the scoped owner, with its newest player. */
  const hosts: Host[] = [];
  /** Owned presses already acted on (generation and id), the latest few: a fact heard twice acts once. */
  let completed: string[] = [];
  let keyOn = false;
  const owner = () => {
    for (let i = hosts.length - 1; i >= 0; i -= 1) {
      const host = hosts[i];
      if (host.players.length) return { host, player: host.players[host.players.length - 1] };
    }
    return null;
  };
  /** The menu key is on while anything holds Back, except while a scoped player owns it. */
  const syncMenuKey = () => {
    const want = count() > 0 && !owner();
    if (want === keyOn) return;
    keyOn = want;
    platform.menuKey?.(want);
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
  const dispatch = (handlers: readonly Handler[], delivery: BackDelivery) => {
    for (const handler of [...handlers].reverse()) {
      if (run(handler, delivery)) return true;
    }
    return false;
  };
  /** The owner acts on a press: the open controls first; the screen exits, once, when none takes it. */
  const act = (scoped: { host: Host }, delivery: BackDelivery): MenuOutcome => {
    if (scoped.host.exiting || !scoped.host.open) return 'none';
    if (dispatch(held, delivery)) return 'taken';
    scoped.host.exiting = true;
    scoped.host.exit();
    return 'exit';
  };
  /** A removal or hardware Back on the scoped path: a press the claim did not own, which acts now, except
   * the other delivery of the same press on the same host (a removal and a hardware Back within
   * SAME_PRESS_MS). */
  const delivered = (scoped: { host: Host }, kind: 'removal' | 'hardware') => {
    const last = scoped.host.unowned;
    if (last && last.kind !== kind && platform.now() - last.at < SAME_PRESS_MS) { scoped.host.unowned = null; return; }
    scoped.host.unowned = { kind, at: platform.now() };
    act(scoped, UNIDENTIFIED);
  };
  const onHardwareBack = () => {
    const scoped = owner();
    if (scoped) { delivered(scoped, 'hardware'); return true; }
    return dispatch(held, UNIDENTIFIED) || dispatch(routes, UNIDENTIFIED) || dispatch(fallbacks, UNIDENTIFIED)
      || [...unhandled].reverse().some(handler => handler(UNIDENTIFIED));
  };
  /** Adds `entry` to `list` until the returned function is called. */
  const enlist = <T>(list: T[], entry: T) => {
    list.push(entry);
    syncMenuKey();
    changed();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      list.splice(list.indexOf(entry), 1);
      syncMenuKey();
      changed();
    };
  };
  return {
    hold(onBack: Handler, options: BackHoldOptions = {}): () => void {
      const list = options.unhandled ? unhandled : options.route ? routes : options.fallback ? fallbacks : held;
      // Use a distinct registration even if two owners share the same callback.
      const handler: Handler = delivery => onBack(delivery);
      list.push(handler);
      if (count() === 1 || list === held) {
        // BackHandler calls its newest listener first. Navigation can subscribe while a
        // route or fallback still holds Back, so bring the dispatcher forward for overlays.
        removeBackListener?.();
        removeBackListener = platform.listen(onHardwareBack);
      }
      syncMenuKey();
      changed();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        list.splice(list.indexOf(handler), 1);
        if (count() === 0) {
          removeBackListener?.();
          removeBackListener = undefined;
        }
        syncMenuKey();
        changed();
      };
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** An open control holds Back, or a press was just handled (the time rule). */
    held: () => held.length > 0 || samePress(),
    /** An open control holds Back now, whatever the last press did. */
    holding: () => held.length > 0,
    /** A new host for a screen (see the header). */
    host(): ScopedHost {
      const state: Host = { exit: () => {}, open: false, exiting: false, players: [], unowned: null, registered: 0 };
      return {
        owns: () => owner()?.host === state,
        isOpen: () => state.open,
        open(exit: () => void) {
          state.exit = exit;
          state.exiting = false;
          state.open = true;
          const release = enlist(hosts, state);
          return () => { state.open = false; release(); };
        },
        player(scope: string): ScopedPlayer {
          state.registered += 1;
          const registration = state.registered;
          const player: Player = { scope, registration };
          const release = enlist(state.players, player);
          return {
            owned(fact) {
              // Native reports, this decides: a press superseded by a newer generation, or one UIKit handled
              // (its screen no longer took Menu), is not this player's to act on.
              if (fact.phase !== 'ended' || state.players.some(other => other.registration > registration)) return 'none';
              if (fact.reason === 'superseded' || fact.takesMenu === false) return 'none';
              const key = `${fact.claim ?? 0}:${fact.id}`;
              if (completed.includes(key)) return 'none';
              completed = [...completed.slice(-31), key];
              return act({ host: state }, IDENTIFIED);
            },
            release,
          };
        },
      };
    },
    /** A pushed screen's removal, prevented while Back was held or while a scoped player owns Back. `pop`: the
     * native stack's removal (Menu's). On the scoped path a pop is a press the claim did not own, acted on
     * now (header); any other removal goes to the open controls, or passes when none holds Back. Otherwise:
     * right after a handled press it is that press (`taken`); else the innermost open control may take it,
     * and `dropped` when none does. */
    fromNavigation(pop = true): NavigationOutcome {
      const scoped = owner();
      if (scoped) {
        if (pop) { delivered(scoped, 'removal'); return 'taken'; }
        if (!held.length) return 'pass';
        return dispatch(held, UNIDENTIFIED) ? 'taken' : 'dropped';
      }
      if (samePress()) return 'taken';
      return dispatch(held, UNIDENTIFIED) ? 'taken' : 'dropped';
    },
  };
}

export type BackHolds = ReturnType<typeof backHolds>;

/**
 * Whether a blocked screen removal is a Back (a press reaching the router, a swipe, tvOS's Menu popping the
 * native stack) rather than the app's own navigation away (a replace, a navigate or a pop to the root, such
 * as opening multiview). A held Back closes what is open first; the app's own navigation should go through.
 */
export function removalIsBack(action: { type: string }): boolean {
  return action.type === 'GO_BACK' || action.type === 'POP';
}
