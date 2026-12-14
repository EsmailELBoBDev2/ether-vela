import { expect, test } from 'bun:test';
import { watchScreen } from './back-harness';

/**
 * A generated sweep over the scoped Back with the native claim (back-holds.ts, player-focus.ts, the model in
 * back-harness.ts) and the step window (back-steps.ts): every ordering of the events of one to three Menu
 * presses, each run at two clock spacings.
 *
 * Channels. Native events happen in native order on one channel (press phases, and the calls JavaScript made
 * as native runs them); the stream reaches JavaScript in order (`S`: everything sent so far arrives); the
 * screen's removals reach it in order (`R`: the next one); hardware Back, key events, the picture's focus
 * answer (`G`) and the player leaving (`L`) are JavaScript's. Order is kept within a channel and free across
 * channels. Excluded as causally impossible:
 * - native runs a disarm before JavaScript asked for it (`L`);
 * - a grant before the first Menu end reached JavaScript (the hand-off starts at the Back);
 * - for arrows, as before: a grant while an arrow that began on a control is down, a key event before the
 *   grant for a press that began on the picture after it, and a picture press without its key event.
 * The stream losing its listener is not swept: that happens only when JavaScript reloads, which ends this
 * JavaScript too.
 *
 * Invariants (per ordering):
 * - menu: dispositions (controls take, route exit, route removed) equal the presses that act (an owned press
 *   that ended; a press not owned that ended or was interrupted, since its removal comes), up to the one that
 *   closed the route; never more;
 * - cancelled: an owned press that was cancelled or interrupted, or a press not owned that was cancelled,
 *   never acts;
 * - arrow: each arrow is handled exactly once as what it was (as before);
 * - clock: the outcome is the same at both spacings, except the family that pairs a press's removal with its
 *   hardware event, which is decided by time by design (SAME_PRESS_MS).
 */

type P = ReturnType<typeof watchScreen>;
type Ev = { ch: string; label: string; run: (p: P, st: Map<string, string>) => void };
type End = 'E' | 'C' | 'I';
interface Scenario {
  family: string;
  channels: Ev[][];
  arrows: { label: string; dir: 1 | -1; key: boolean; long?: boolean }[];
  options?: Parameters<typeof watchScreen>[0];
  constraint?: (order: Ev[]) => boolean;
  /** A stated limit: a press not owned may do nothing here. */
  unownedMayDrop?: boolean;
  /** Checked after the run (at both spacings): a cause, or null. */
  after?: (p: P) => string | null;
  /** Decided by time by design: excluded from the clock invariant (every press is still judged). */
  timed?: 'close';
  /** The family pairs a press's removal with its hardware Back (one of them is that press's own). */
  pairs?: boolean;
}

function merges(channels: Ev[][]): Ev[][] {
  const out: Ev[][] = [];
  const seen = new Set<string>();
  const walk = (idx: number[], acc: Ev[]) => {
    let done = true;
    const tried = new Set<string>();
    for (let c = 0; c < channels.length; c += 1) {
      if (idx[c] >= channels[c].length) continue;
      done = false;
      const next = channels[c][idx[c]];
      // Identical tokens on different channels give the same ordering: walk one of them.
      if (tried.has(next.label)) continue;
      tried.add(next.label);
      const nextIdx = idx.slice();
      nextIdx[c] += 1;
      walk(nextIdx, [...acc, next]);
    }
    if (done) {
      const key = acc.map(e => e.label).join(' ');
      if (!seen.has(key)) { seen.add(key); out.push(acc); }
    }
  };
  walk(channels.map(() => 0), []);
  return out;
}

const ev = (ch: string, label: string, run: Ev['run']): Ev => ({ ch, label, run });
const pos = (order: Ev[], label: string) => order.findIndex(e => e.label === label);
/** Filled from the first run of the pinned test below (the unclaimed pairing, a stated limit). */
const UNCLAIMED_PINNED = { total: 5245, failing: 3847 };
const S = (n: number) => Array.from({ length: n }, () => ev('stream', 'S', p => p.deliverAll()));
const R = (n: number) => Array.from({ length: n }, () => ev('removals', 'R', p => p.removal()));
const menuEv = (k: number, end: End) => [
  ev('native', `B${k}`, p => p.native.menuBegan(k)),
  end === 'E' ? ev('native', `E${k}`, p => p.native.menuEnded(k))
  : end === 'C' ? ev('native', `C${k}`, p => p.native.menuCancelled(k))
  : ev('native', `I${k}`, p => p.native.menuInterrupted(k)),
];
const combos = (n: number): End[][] => {
  if (n === 1) return [['E'], ['C'], ['I']];
  if (n === 2) return (['E', 'C', 'I'] as End[]).flatMap(a => (['E', 'C', 'I'] as End[]).map(b => [a, b]));
  return [['E', 'E', 'E'], ['E', 'C', 'E'], ['E', 'I', 'E']];
};
/** The grant comes after the first Menu end reached JavaScript: after a delivery that follows it. */
const grantAfterEnd = (o: Ev[]) => {
  const g = pos(o, 'G');
  if (g < 0) return true;
  const end = o.findIndex(e => e.label === 'E1');
  return end >= 0 && o.slice(end + 1, g).some(e => e.label === 'S');
};

function menuScenarios(): Scenario[] {
  const out: Scenario[] = [];
  // Owned presses (armed from the start): facts only.
  for (const n of [1, 2, 3]) for (const ends of combos(n)) {
    const native = ends.flatMap((end, i) => menuEv(i + 1, end));
    const channels: Ev[][] = [native, S(native.length)];
    if (n < 3 && ends[0] === 'E') channels.push([ev('focus', 'G', p => p.grant())]);
    out.push({ family: `owned${n} ${ends.join('')}`, channels, arrows: [],
      options: { armed: true }, constraint: grantAfterEnd });
  }
  // Presses not owned (a host without the claim): each ended or interrupted press gives a removal.
  for (const n of [1, 2, 3]) for (const ends of combos(n)) {
    const native = ends.flatMap((end, i) => menuEv(i + 1, end));
    const removals = ends.filter(e => e !== 'C').length;
    out.push({ family: `unowned${n} ${ends.join('')}`, channels: [native, R(removals)],
      arrows: [], options: { claims: false } });
  }
  // A press not owned whose hardware event also reaches JavaScript (any order), and late after the route went.
  for (const end of ['E', 'I'] as const) {
    const native = menuEv(1, end);
    out.push({ family: `unowned1 ${end}+H`, channels: [native, R(1), [ev('hw', 'H', p => p.hardware())]], arrows: [], options: { claims: false }, timed: 'close', pairs: true,
      constraint: o => pos(o, 'H') > pos(o, `${end}1`) });
  }
  // A press not owned (before arming) whose screen tap is cancelled, so the screen sends no removal: it still
  // acts once.
  // A stated limit: a press not owned whose screen tap was cancelled (Right inside a held Menu before the
  // player has armed) does nothing; once armed the claim owns it.
  out.push({ family: 'unowned tap cancelled', arrows: [], unownedMayDrop: true,
    channels: [[ev('native', 'B1', p => p.native.menuBegan(1)), ev('native', 'E1', p => p.native.menuEndedTapCancelled(1))], S(2), R(1)] });
  return out;
}

function raceScenarios(): Scenario[] {
  const out: Scenario[] = [];
  // Arming and presses race, the player staying: no outcome may depend on the clock here.
  for (const ends of [['E'], ['C'], ['I'], ['E', 'E'], ['E', 'C']] as End[][]) {
    const presses = ends.flatMap((end, i) => menuEv(i + 1, end));
    const removals = ends.filter(e => e !== 'C').length;
    out.push({ family: `race arm/press ${ends.join('')}`, channels: [presses, [ev('native', 'Ca', p => p.native.call())], S(ends.length + 1), R(removals)], arrows: [] });
  }
  // Arming, presses and the player leaving race: a press begun before native armed is not owned (its removal
  // acts); one begun after is owned; one that ends after native ran the disarm gets its removal instead.
  for (const ends of [['E'], ['C'], ['I'], ['E', 'E']] as End[][]) {
    const presses = ends.flatMap((end, i) => menuEv(i + 1, end));
    const calls = [ev('native', 'Ca', p => p.native.call()), ev('native', 'Cd', p => p.native.call())];
    const removals = ends.filter(e => e !== 'C').length;
    const channels: Ev[][] = [presses, calls, [ev('js', 'L', p => p.leave())], S(ends.length + 1), R(removals)];
    // After the player left, the screen is on the base path (the time rule): judged with presses far apart.
    out.push({ family: `race arm/press/leave ${ends.join('')}`, channels, arrows: [],
      timed: 'close', constraint: o => pos(o, 'Cd') > pos(o, 'L') });
  }
  // A replacement player: the first leaves and a second arms while a press of the first is down.
  {
    const channels: Ev[][] = [
      [ev('native', 'B1', p => p.native.menuBegan(1)), ev('native', 'E1', p => p.native.menuEnded(1))],
      [ev('native', 'Cd', p => p.native.call()), ev('native', 'Ca2', p => p.native.call())],
      [ev('js', 'L', p => p.leave()), ev('js', 'A2', p => p.rearm())],
      S(3), R(1),
    ];
    out.push({ family: 'race replacement player', channels, arrows: [], options: { armed: true },
      constraint: o => pos(o, 'Cd') > pos(o, 'L') && pos(o, 'Ca2') > pos(o, 'A2') });
  }
  return out;
}

/** The claim's own events (fix round 1): a successor player, a late emitter or scope, a release mid-press with
 * the controls hidden, the player unmounting before an acknowledgment. Small families, each on its own. */
function claimScenarios(): Scenario[] {
  const out: Scenario[] = [];
  const call = (label: string, kind: 'arm' | 'disarm' | 'start' | 'stop') => ev(`c-${kind}`, label, p => p.native.call(kind));
  // A press of generation 1 that ends after generation 2 armed on the same screen.
  out.push({ family: 'successor', arrows: [], options: { armed: true, menuOpen: true },
    channels: [
      [ev('native', 'B1', p => p.native.menuBegan(1)), ev('native', 'E1', p => p.native.menuEnded(1))],
      [ev('js', 'L', p => p.leave()), ev('js', 'A2', p => p.rearm())],
      [call('Cd', 'disarm')], [call('Ca2', 'arm')], S(4), R(1),
    ],
    constraint: o => pos(o, 'Cd') > pos(o, 'L') && pos(o, 'Ca2') > pos(o, 'A2') });
  // The emitter is set late (the module's start hook runs on a later turn): arming may run before it.
  for (const ends of [['E'], ['E', 'E']] as End[][]) {
    const presses = ends.flatMap((end, i) => menuEv(i + 1, end));
    out.push({ family: `late emitter ${ends.join('')}`, arrows: [], options: { emitter: 'late' },
      channels: [presses, [call('Cs', 'start')], [call('Ca', 'arm')], S(ends.length * 2 + 1), R(ends.length)] });
  }
  // The scope reaches its window late.
  out.push({ family: 'late scope E', arrows: [], options: { scopeLate: true },
    channels: [menuEv(1, 'E'), [ev('native', 'W', p => p.native.scopeArrives())], [call('Ca', 'arm')], S(3), R(1)] });
  // Controls hidden (one Back hid them), then a press during which the player releases and disarms. The model
  // reads the prevention prop at the native instant and lets UIKit close the route when nothing prevents it,
  // so this family holds by that assumption; the simulator run checks it.
  // Judged per press at both spacings; the clock decides only whether the base path's time rule takes the
  // second press as the first (10 ms apart).
  out.push({ family: 'release mid-press, controls hidden', arrows: [], options: { armed: true }, timed: 'close',
    channels: [
      [ev('native', 'B1', p => p.native.menuBegan(1)), ev('native', 'E1', p => p.native.menuEnded(1)), ev('js', 'S1', p => p.settle()),
        ev('js', 'G', p => p.grant()), ev('native', 'B2', p => p.native.menuBegan(2)), ev('native', 'E2', p => p.native.menuEnded(2))],
      [ev('js', 'L', p => p.leave())], [call('Cd', 'disarm')], S(3), R(1),
    ],
    constraint: o => pos(o, 'L') > pos(o, 'G') && pos(o, 'Cd') > pos(o, 'L') });
  // The player arms and leaves before the stream has its emitter: the disarm is still answered, so the
  // arming's listener goes; a press after it is not owned and acts by its removal.
  out.push({ family: 'late emitter, leave', arrows: [], options: { emitter: 'late' },
    channels: [[call('Ca', 'arm')], [ev('js', 'L', p => p.leave())], [call('Cd', 'disarm')], [call('Cs', 'start')],
      [ev('native', 'B1', p => p.native.menuBegan(1)), ev('native', 'E1', p => p.native.menuEnded(1))], S(3), R(1)],
    // One main queue: the disarm runs after the arm it follows.
    constraint: o => pos(o, 'Cd') > pos(o, 'L') && pos(o, 'Cd') > pos(o, 'Ca') && pos(o, 'B1') > pos(o, 'Cd') && pos(o, 'B1') > pos(o, 'Cs'),
    after: p => p.native.listeners() > 1 ? 'a disarmed listener kept' : null });
  // A page is pushed over the route while an owned press's fact is on its way.
  out.push({ family: 'covered', arrows: [], options: { armed: true },
    channels: [[ev('native', 'B1', p => p.native.menuBegan(1)), ev('native', 'E1', p => p.native.menuEnded(1))],
      [ev('js', 'P', p => p.cover())], S(3), R(1)],
    constraint: o => pos(o, 'P') > pos(o, 'E1') });
  // The player unmounts (its listeners go, so the stream stops) right after a press acted from its fact.
  out.push({ family: 'unmount after a fact', arrows: [], options: { armed: true, menuOpen: true },
    channels: [
      [ev('native', 'B1', p => p.native.menuBegan(1)), ev('native', 'E1', p => p.native.menuEnded(1)), ev('js', 'S1', p => p.deliverAll()),
        ev('js', 'U', p => p.unmount())],
      [call('Cd', 'disarm'), ev('js', 'Sd', p => p.deliverAll()), call('Cx', 'stop')], R(1),
    ],
    constraint: o => pos(o, 'Cd') > pos(o, 'U') });
  return out;
}

function arrowScenarios(extra: { arrowClaim?: boolean } = {}): Scenario[] {
  const out: Scenario[] = [];
  const variants: { name: string; arrows: { dir: 1 | -1; key: boolean; long?: boolean }[] }[] = [
    { name: 'R', arrows: [{ dir: 1, key: true }] },
    // A long press: React Native publishes its first key event while it is still down (action 0), the last
    // after its end.
    { name: 'R-long', arrows: [{ dir: 1, key: true, long: true }] },
    { name: 'R-nokey', arrows: [{ dir: 1, key: false }] },
    { name: 'RR', arrows: [{ dir: 1, key: true }, { dir: 1, key: true }] },
    { name: 'RL', arrows: [{ dir: 1, key: true }, { dir: -1, key: true }] },
  ];
  for (const v of variants) for (const beforeEnd of [false, true]) {
    if (beforeEnd && v.arrows.length > 1) continue;
    const t = (dir: number) => (dir === 1 ? 'right' : 'left');
    const arrowEvs = v.arrows.flatMap((a, i) => [
      ev('native', `a${10 + i}B`, p => p.native.arrowBegan(10 + i, a.dir)),
      ev('native', `a${10 + i}E`, p => p.native.arrowEnded(10 + i, a.dir)),
    ]);
    const native = [ev('native', 'B1', p => p.native.menuBegan(1))];
    if (beforeEnd) native.push(arrowEvs[0], ev('native', 'E1', p => p.native.menuEnded(1)), arrowEvs[1]);
    else native.push(ev('native', 'E1', p => p.native.menuEnded(1)), ...arrowEvs);
    // A key event names where focus was when its press began.
    const where = (p: P, i: number) => p.native.origin(10 + i) ?? (p.visible() ? 'player-close' : 'player-stage-input');
    const keys = v.arrows.flatMap((a, i) => (!a.key ? [] : a.long
      ? [ev('keys', `k${10 + i}s`, p => p.key(a.dir === 1 ? 'longRight' : 'longLeft', where(p, i), 0, 10 + i)),
        ev('keys', `k${10 + i}`, p => p.key(a.dir === 1 ? 'longRight' : 'longLeft', where(p, i), 1, 10 + i))]
      : [ev('keys', `k${10 + i}`, p => p.key(t(a.dir), where(p, i), 1, 10 + i))]));
    const channels: Ev[][] = [native, S(3), [ev('focus', 'G', p => p.grant())]];
    if (keys.length) channels.push(keys);
    out.push({
      family: `back+${v.name}${beforeEnd ? ' began with Menu down' : ''}`, channels,
      arrows: v.arrows.map((a, i) => ({ label: `a${10 + i}`, dir: a.dir, key: a.key, long: a.long })), options: { armed: true, ...extra },
      constraint: o => {
        if (!grantAfterEnd(o) || pos(o, 'G') < 0) return false;
        const g = pos(o, 'G');
        for (let i = 0; i < v.arrows.length; i += 1) {
          const b = pos(o, `a${10 + i}B`), e = pos(o, `a${10 + i}E`), k = pos(o, `k${10 + i}`);
          if (b < g && g < e) return false;
          if (b > g && k >= 0 && k < g) return false;
          if (b > g && !v.arrows[i].key) return false;
          // React Native publishes a key event after its press ends; JavaScript hears it after that.
          if (k >= 0 && k < e) return false;
          // A long press's first key event comes while it is down.
          const ks = pos(o, `k${10 + i}s`);
          if (v.arrows[i].long && (ks < b || ks > e || (b > g && ks < g))) return false;
        }
        return true;
      },
    });
  }
  return out;
}

function run(s: Scenario, order: Ev[], spacing: number) {
  const p = watchScreen(s.options);
  const st = new Map<string, string>();
  for (const e of order) { e.run(p, st); p.advance(spacing); }
  p.settle(spacing);
  p.advance(5000);
  return p;
}

function check(s: Scenario, order: Ev[], count: (kinds: { owned: number; unowned: number }) => void = () => {}): string[] {
  const a = run(s, order, 10);
  const b = run(s, order, 2000);
  count({ owned: a.native.presses().filter(m => m.owned).length, unowned: a.native.presses().filter(m => !m.owned).length });
  const causes: string[] = [];
  const outcome = (p: P) => JSON.stringify({ d: p.dispositions(), e: p.out.exits, s: p.out.seeks, n: p.out.navigation });
  if (!s.timed && outcome(a) !== outcome(b)) causes.push('clock changes the outcome');
  // Per press (the disposition table in the notes), at both spacings; a family that pairs a press's removal
  // with its hardware Back is judged where the two deliveries of one press come close together.
  for (const p of s.pairs ? [a] : [a, b]) {
    for (const press of p.native.presses()) {
      const acted = p.acts(press.k).length;
      if (p.acts(press.k).some(how => how.endsWith('while covered'))) causes.push('a press acted on a covered route');
      else if (acted > 1) causes.push('a press acted twice');
      else if (press.terminal === 'cancelled' && acted) causes.push('a cancelled press acted');
      else if (press.owned && press.terminal === 'interrupted' && acted) causes.push('an interrupted press acted');
      else if (press.terminal === 'ended' && press.successor && acted) causes.push('a press acted on the next player');
      else if (press.terminal === 'ended' && press.routeAtEnd && !press.successor && !acted) {
        // Allowed: another press closed the route first, a page was pushed over the route or a replacement
        // player registered before its fact arrived (named drops), a stated limit, or the base path's time
        // rule took it as that press.
        // A press that ends after another press already closed the route has nothing left to act on.
        const closedFirst = p.closer() !== undefined && p.closer() !== press.k;
        const named = p.coveredAfter(press.k) || p.superseded(press.k) || (!press.owned && s.unownedMayDrop);
        if (!closedFirst && !named && p.absorbed(press.k) !== 'base' && !(s.pairs && p.absorbed(press.k))) causes.push('a press did nothing');
      }
    }
    const cause = s.after?.(p);
    if (cause) causes.push(cause);
  }
  const closed = a.out.exits + a.out.pops > 0;
  if (s.arrows.length && !closed) {
    const labels = order.map(e => e.label);
    const g = labels.indexOf('G');
    const natives = order.filter(e => e.ch === 'native').map(e => e.label);
    let seeks = 0;
    let navigation = 0;
    for (const arrow of s.arrows) {
      // A long press is counted, as zero: it is neither a step nor a navigation. In the hand-off its window
      // press steps no more and its events are consumed; otherwise React Native's longRight and longLeft go
      // to the router as a hold (out.other), never as a tap. So any seek or navigation in a long-only family
      // is an extra action and fails below as "handled twice".
      if (arrow.long) continue;
      const began = labels.indexOf(`${arrow.label}B`);
      const beforeEnd = natives.indexOf(`${arrow.label}B`) < natives.indexOf('E1');
      if (began > g) seeks += 1;
      else if (beforeEnd) navigation += arrow.key ? 1 : 0;
      else seeks += 1;
    }
    if (a.out.seeks.length > seeks || a.out.navigation.length > navigation) causes.push('an arrow handled twice');
    else if (a.out.seeks.length < seeks || a.out.navigation.length < navigation) causes.push('an arrow lost');
  }
  return causes;
}

function sweep(scenarios: Scenario[]) {
  const groups = new Map<string, { count: number; example: string }>();
  let total = 0;
  let failing = 0;
  let owned = 0;
  let unowned = 0;
  for (const s of scenarios) {
    for (const order of merges(s.channels)) {
      if (s.constraint && !s.constraint(order)) continue;
      total += 1;
      const causes = check(s, order, kinds => { owned += kinds.owned; unowned += kinds.unowned; });
      if (!causes.length) continue;
      failing += 1;
      for (const cause of causes) {
        const key = `${cause} | ${s.family}`;
        const g = groups.get(key);
        if (g) g.count += 1;
        else groups.set(key, { count: 1, example: `${order.map(e => e.label).join(' ')}  ->  ${run(s, order, 10).out.log.join(', ')}` });
      }
    }
  }
  const lines = [`sweep: ${total} orderings, ${failing} failing; Menu presses owned ${owned}, not owned ${unowned}`];
  for (const [key, g] of [...groups.entries()].sort((x, y) => y[1].count - x[1].count)) lines.push(`  ${g.count}  ${key}\n       e.g. ${g.example}`);
  return { total, failing, owned, unowned, groups, text: lines.join('\n') };
}

test('the Menu sweep: owned presses, presses not owned and strays all hold', () => {
  const result = sweep(menuScenarios());
  if (result.failing) console.log(result.text.split('\n').slice(0, 40).join('\n'));
  expect(result.owned).toBeGreaterThan(1000);
  expect(result.unowned).toBeGreaterThan(1000);
  expect(result.failing).toBe(0);
});

test('the Menu sweep: arming, leaving and replacement races all hold', () => {
  const result = sweep(raceScenarios());
  if (result.failing) console.log(result.text.split('\n').slice(0, 40).join('\n'));
  expect(result.owned).toBeGreaterThan(1000);
  expect(result.unowned).toBeGreaterThan(1000);
  expect(result.failing).toBe(0);
}, 120_000);

test('the claim sweep: successor, late emitter or scope, release mid-press, covered, unmount after a fact', () => {
  const result = sweep(claimScenarios());
  if (result.failing) console.log(result.text.split('\n').slice(0, 40).join('\n'));
  expect(result.owned).toBeGreaterThan(10);
  expect(result.failing).toBe(0);
}, 120_000);

// Left and Right in the hand-off: the claim takes an arrow that begins in the window (native order) and React
// Native's key event for it comes as an identified fact, so nothing is paired by order or by time.
test('the arrow sweep: every arrow in the hand-off steps once or navigates once, in every order', () => {
  const result = sweep(arrowScenarios());
  if (result.failing) console.log(result.text.split('\n').slice(0, 40).join('\n'));
  expect(result.total).toBeGreaterThan(1000);
  expect(result.failing).toBe(0);
});

// The stated limit: an arrow native does not claim (here: none claimed) still pairs with its key event by
// order and time, as on the pushed head. Pinned so a change to that pairing is noticed.
test('pinned: without the arrow claim, the unclaimed pairing fails this many orderings', () => {
  const result = sweep(arrowScenarios({ arrowClaim: false }));
  expect({ total: result.total, failing: result.failing }).toEqual(UNCLAIMED_PINNED);
});
