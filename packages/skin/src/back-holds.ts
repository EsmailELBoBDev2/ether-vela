// The bookkeeping behind menu-key.ts, free of React Native so it can be tested: which holds are open,
// which one takes a Back press, and when tvOS's menu key must be enabled. Open controls get
// the first chance, then route history, then root fallbacks.
//
// The scoped path (Apple TV watch playback). While a screen that can close itself (the watch route, pushed
// over another page) hosts a player in front that reports its presses (the press scope's facts), that
// player's completed Menu presses are the only Back authority: each completed press, told by its scope and
// press id, is offered once to the open controls (`held`), and when none takes it the screen exits, once.
// A cancelled or reset press does nothing. The other two ways the same press can reach JavaScript are
// consumed and act on nothing: the native stack's removal of the screen (prevented throughout playback and
// handed to fromNavigation) and the hardware Back event. tvOS's menu key stays disabled meanwhile, so React
// Native's Menu recognizer is off the view and a Menu press that ends during playback produces no hardware
// event at all; it is enabled again only after the screen stops hosting the player, by which time the
// exiting press has ended, so no late hardware event of it can reach the page underneath. Nothing is paired
// by count or by time on this path.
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

interface Screen { exit: () => void; exiting: boolean }
interface Player { scope: string; removal?: () => void }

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
  /** Screens that host a scoped player and can close themselves, newest last; players in front that report
   * their presses, newest last. The newest of each is the scoped owner. */
  const screens: Screen[] = [];
  const players: Player[] = [];
  /** Completed scoped presses already acted on (scope and id), the latest few: a fact heard twice acts once. */
  let completed: string[] = [];
  let keyOn = false;
  const owner = () => (screens.length && players.length ? { screen: screens[screens.length - 1], player: players[players.length - 1] } : null);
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
  const onHardwareBack = () => {
    // The scoped path: a hardware event is never a press of its own (the menu key is off; one sent before it
    // went off is a press the player's facts already account for).
    if (owner()) return true;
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
    /** A scoped player owns Back now (its screen prevents its removal throughout). */
    scoped: () => owner() !== null,
    /** A screen that hosts players and closes itself with `exit` (the watch route, pushed over a page), while
     * it can. Returns its release. */
    screen(exit: () => void): () => void {
      return enlist<Screen>(screens, { exit, exiting: false });
    },
    /** A player in front that reports its presses, by its scope; `removal` hears each removal consumed for it
     * (its press facts may still be on their way). Returns its release. */
    player(scope: string, removal?: () => void): () => void {
      return enlist<Player>(players, { scope, removal });
    },
    /** A pushed screen's removal, prevented while Back was held or while a scoped player owns Back. `pop`: the
     * native stack's removal (Menu's). On the scoped path a pop is consumed (the press's fact acts), and any
     * other removal no open control holds passes. Otherwise: right after a handled press it is that press
     * (`taken`); else the innermost open control may take it, and `dropped` when none does. */
    fromNavigation(pop = true): NavigationOutcome {
      const scoped = owner();
      if (scoped) {
        if (pop) { scoped.player.removal?.(); return 'taken'; }
        if (!held.length && !samePress()) return 'pass';
      }
      if (samePress()) return 'taken';
      return dispatch(held, UNIDENTIFIED) ? 'taken' : 'dropped';
    },
    /** The Menu press `id` of the player `scope` completed (its `ended` fact). On the scoped path it is offered
     * once to the open controls; when none takes it the screen exits, once. */
    menuCompleted(scope: string, id: number): MenuOutcome {
      const scoped = owner();
      if (!scoped || scoped.player.scope !== scope || scoped.screen.exiting) return 'none';
      const key = `${scope}:${id}`;
      if (completed.includes(key)) return 'none';
      completed = [...completed.slice(-31), key];
      if (dispatch(held, IDENTIFIED)) return 'taken';
      scoped.screen.exiting = true;
      scoped.screen.exit();
      return 'exit';
    },
  };
}

export type BackHolds = ReturnType<typeof backHolds>;
