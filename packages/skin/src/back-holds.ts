// The bookkeeping behind menu-key.ts, free of React Native so it can be tested: which holds are open,
// which one takes a Back press, and when tvOS's menu key must be enabled. Open controls get
// the first chance, then route history, then root fallbacks.
//
// The scoped path (Apple TV watch playback). A screen that can close itself (the watch route, pushed over
// another page) opens a host while it can; the player it hosts registers with that host (an explicit
// association, never the newest of two separate lists) while it is in front on a host that reports its
// presses. While an open host has such a player, that player's completed Menu presses (its press scope's
// facts, told by scope and press id) are Back's authority: each is offered once to the open controls
// (`held`), and when none takes it the screen exits, once. A cancelled press does nothing. The screen
// prevents its removal throughout, and tvOS's menu key stays disabled, so React Native's Menu recognizer is
// off the view and a Menu press that ends during playback produces no hardware event.
//
// It fails open. The native stack's removal (and a hardware Back) is consumed only for a Menu press the
// scope saw begin, once each, the oldest first: the scope hears a Menu press begin before the stack's
// removal of it reaches JavaScript (in every simulator capture), so a removal with no unclaimed scoped
// press is a press outside the scope
// (focus elsewhere, the scope gone, or forgotten when the app left the foreground) and acts at once: the
// open controls first, and the screen exits when none takes it. A second delivery of that same press (its
// hardware event and its removal, while the menu key goes off) within SAME_PRESS_MS acts once. A press the
// scope lost (a `reset` of it, or of its recognizer) acts at once, and its removal is consumed; a cancelled
// one does nothing, and a removal after it acts as a press of its own. One gap is left: a scoped press whose
// removal never comes stays claimable, so the next press outside the scope is consumed once (a time limit
// on the claim would turn a slow removal into a second Back instead).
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

/** A Menu press the scope saw begin, and what has been heard of it. */
interface MenuPress { id: number; removal: boolean; hardware: boolean; acted: boolean }
/** `presses`: the latest Menu presses the scope saw begin, oldest first (a few). */
interface Player { scope: string; presses: MenuPress[] }
interface Host { exit: () => void; open: boolean; exiting: boolean; players: Player[] }

/** A player's part in the scoped path, from its host (back-holds.ts header). */
export interface ScopedPlayer {
  /** Its Menu press `id` began. */
  began(id: number): void;
  /** Its Menu press `id` completed: offered once to the open controls; the screen exits when none takes it.
   * Only a press whose begin it heard as the owner. */
  completed(id: number): MenuOutcome;
  /** Its Menu press `id` (0: whichever is down) was cancelled (nothing acts), or reset (lost by the scope:
   * it acts now, once, as a completed press would). */
  lost(id: number, phase: 'cancelled' | 'reset'): MenuOutcome;
  /** The scope forgot its presses (the app left the foreground). */
  forget(): void;
  release(): void;
}

/** A screen's host for the scoped path: open while the screen can close itself with `exit`. */
export interface ScopedHost {
  open(exit: () => void): () => void;
  /** Whether this host is the scoped owner now (open, with a player in front that reports its presses). */
  owns(): boolean;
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
  /** Completed scoped presses already acted on (scope and id), the latest few: a fact heard twice acts once. */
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
    if (scoped.host.exiting) return 'none';
    if (dispatch(held, delivery)) return 'taken';
    scoped.host.exiting = true;
    scoped.host.exit();
    return 'exit';
  };
  /** A removal or hardware Back on the scoped path: the scope's last Menu press if it has not had one yet
   * (consumed: its fact acts), otherwise a press outside the scope, which acts now (fail open). */
  let unscopedAt = -Infinity;
  const delivered = (scoped: { host: Host; player: Player }, kind: 'removal' | 'hardware') => {
    // The oldest press without one: a removal may reach JavaScript after the next press began.
    const press = scoped.player.presses.find(p => !p[kind]);
    if (press) { press[kind] = true; return; }
    // The same press outside the scope, delivered twice (hardware and removal): once.
    if (platform.now() - unscopedAt < SAME_PRESS_MS) return;
    unscopedAt = platform.now();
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
      if (count() === 1) removeBackListener = platform.listen(onHardwareBack);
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
    /** A new host for a screen (see the header). */
    host(): ScopedHost {
      const state: Host = { exit: () => {}, open: false, exiting: false, players: [] };
      return {
        owns: () => owner()?.host === state,
        open(exit: () => void) {
          state.exit = exit;
          state.exiting = false;
          state.open = true;
          const release = enlist(hosts, state);
          return () => { state.open = false; release(); };
        },
        player(scope: string): ScopedPlayer {
          const player: Player = { scope, presses: [] };
          const release = enlist(state.players, player);
          const mine = () => { const scoped = owner(); return scoped && scoped.player === player ? scoped : null; };
          return {
            began(id) {
              if (!mine()) return;
              unscopedAt = -Infinity;
              player.presses = [...player.presses.slice(-3), { id, removal: false, hardware: false, acted: false }];
            },
            completed(id) {
              const scoped = mine();
              if (!scoped) return 'none';
              const key = `${scope}:${id}`;
              if (completed.includes(key)) return 'none';
              completed = [...completed.slice(-31), key];
              // Only a press whose begin this player heard as the owner: one it did not hear had its removal
              // act already, as a press outside the scope.
              const press = player.presses.find(p => p.id === id);
              if (!press || press.acted) return 'none';
              press.acted = true;
              return act(scoped, IDENTIFIED);
            },
            lost(id, phase) {
              const scoped = mine();
              // A recognizer reset (id 0) counts for the newest press, which may still be down.
              const press = id === 0 ? player.presses[player.presses.length - 1] : player.presses.find(p => p.id === id);
              if (!scoped || !press || press.acted) return 'none';
              if (phase === 'cancelled') { player.presses = player.presses.filter(p => p !== press); return 'none'; }
              press.acted = true;
              return act(scoped, IDENTIFIED);
            },
            forget() { player.presses = []; },
            release,
          };
        },
      };
    },
    /** A pushed screen's removal, prevented while Back was held or while a scoped player owns Back. `pop`: the
     * native stack's removal (Menu's). On the scoped path a pop is the scope's last Menu press if it has not
     * had one (consumed), otherwise a press outside the scope, acted on now; any other removal goes to the
     * open controls, or passes when none holds Back. Otherwise: right after a handled press it is that press
     * (`taken`); else the innermost open control may take it, and `dropped` when none does. */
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
