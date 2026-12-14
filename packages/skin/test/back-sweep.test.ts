import { expect, test } from 'bun:test';
import { watchPlayer } from './back-harness';

/**
 * A generated sweep over the scoped Back and the step window (back-holds.ts, back-steps.ts, wired as in
 * back-harness.ts): every ordering of the events of one to three presses, each run at two clock spacings.
 *
 * Channels. The scope's facts reach JavaScript in native order on one channel; the native stack's removals
 * on another; React Native's key events and hardware Back on others; the picture's focus answer comes from
 * JavaScript's own request. Order is kept within a channel and free across channels, so every merge of the
 * channels is generated. Excluded as causally impossible:
 * - facts out of native order: a press's end before its began, or the presses' facts reordered (native
 *   order is the scope's recognizer order, delivered in order on one emitter);
 * - a removal for a press outside the scope together with facts for it (the scope saw no press);
 * - a grant while an arrow that began on a control is down (requestFocus declines while a scope press is
 *   down), and a grant before the first Menu end (the hand-off starts at the Back);
 * - a key event for a press on the picture missing (the picture always sends one); a key event before its
 *   own press's began fact is allowed (another channel), but not one before the grant for a press that began
 *   on the picture after it;
 * - a hardware Back after the grant: one exists only for a press that ended while the menu key was on, which
 *   is before the player took Back (in flight as it did), so it comes while the controls still hold Back.
 *
 * Invariants (per ordering):
 * - menu: dispositions (controls take, route exit, route removed) equal the Menu presses that completed or
 *   reached JavaScript only as a removal, counted up to the one that closed the route; never more;
 * - cancelled: a cancelled press never acts (all presses cancelled: no disposition);
 * - trap: a press with no facts (outside the scope) always gets a disposition;
 * - arrow: each arrow is handled exactly once as what it was: a window step (began on a control after the
 *   Menu end, before the grant), navigation (began on a control while Menu was down, if it has a key
 *   event), or a seek from the picture;
 * - clock: the outcome is the same at both spacings.
 */

type Ev = { ch: string; label: string; run: (p: ReturnType<typeof watchPlayer>, st: Map<string, string>) => void };
interface Scenario { family: string; channels: Ev[][]; menus: { cancelled: boolean; scoped: boolean }[]; arrows: Arrow[]; constraint?: (order: Ev[]) => boolean }
interface Arrow { label: string; dir: 1 | -1; key: boolean }

function merges(channels: Ev[][]): Ev[][] {
  const out: Ev[][] = [];
  const walk = (idx: number[], acc: Ev[]) => {
    let done = true;
    for (let c = 0; c < channels.length; c += 1) {
      if (idx[c] >= channels[c].length) continue;
      done = false;
      const next = idx.slice();
      next[c] += 1;
      walk(next, [...acc, channels[c][idx[c]]]);
    }
    if (done) out.push(acc);
  };
  walk(channels.map(() => 0), []);
  return out;
}

const ev = (ch: string, label: string, run: Ev['run']): Ev => ({ ch, label, run });
const pos = (order: Ev[], label: string) => order.findIndex(e => e.label === label);

function menuScenarios(): Scenario[] {
  const out: Scenario[] = [];
  const ends = ['E', 'C', 'R', 'R0'] as const;
  const endEv = (id: number, end: typeof ends[number]) =>
    end === 'E' ? ev('facts', `E${id}`, p => p.fact(id, 'menu', 'ended'))
    : end === 'C' ? ev('facts', `C${id}`, p => p.fact(id, 'menu', 'cancelled'))
    : end === 'R' ? ev('facts', `R${id}`, p => p.fact(id, 'menu', 'reset'))
    : ev('facts', `R0.${id}`, p => p.fact(0, 'none', 'reset', 'none'));
  // One press: every end, with or without its removal, with or without a hardware event, with a grant.
  for (const end of ends) for (const removal of [true, false]) for (const hw of [false, true]) {
    const channels: Ev[][] = [[ev('facts', 'B1', p => p.fact(1, 'menu', 'began')), endEv(1, end)]];
    if (removal) channels.push([ev('nav', 'N1', p => p.N())]);
    if (hw) channels.push([ev('hw', 'H1', p => p.H())]);
    channels.push([ev('focus', 'G', p => p.grant())]);
    out.push({ family: `menu1 ${end}${removal ? '+N' : ''}${hw ? '+H' : ''}`, channels, menus: [{ cancelled: end === 'C', scoped: true }], arrows: [],
      constraint: o => (pos(o, 'G') > pos(o, endEv(1, end).label) || end !== 'E') && (!hw || pos(o, 'H1') < pos(o, 'G')) });
  }
  // Two and three completed or cancelled presses, each with its removal, and the grant.
  for (const count of [2, 3]) {
    const combos: ('E' | 'C')[][] = count === 2 ? [['E', 'E'], ['E', 'C'], ['C', 'E']] : [['E', 'E', 'E']];
    for (const kinds of combos) {
      const facts: Ev[] = [];
      const nav: Ev[] = [];
      kinds.forEach((end, i) => {
        const id = i + 1;
        facts.push(ev('facts', `B${id}`, p => p.fact(id, 'menu', 'began')), endEv(id, end));
        nav.push(ev('nav', `N${id}`, p => p.N()));
      });
      const channels = [facts, nav, ...(count === 2 ? [[ev('focus', 'G', p => p.grant())]] : [])];
      out.push({ family: `menu${count} ${kinds.join('')}+N`, channels, menus: kinds.map(k => ({ cancelled: k === 'C', scoped: true })), arrows: [],
        constraint: o => !o.some(e => e.label === 'G') || pos(o, 'G') > pos(o, `E1`) || kinds[0] !== 'E' });
    }
  }
  // Presses outside the scope: removals only (one to three), sometimes with a hardware event.
  for (const count of [1, 2, 3]) for (const hw of [false, true]) {
    const nav = Array.from({ length: count }, (_, i) => ev('nav', `N${i + 1}`, p => p.N()));
    const channels: Ev[][] = [nav];
    if (hw) channels.push([ev('hw', 'H1', p => p.H())]);
    out.push({ family: `outside${count}${hw ? '+H' : ''}`, channels, menus: Array.from({ length: count }, () => ({ cancelled: false, scoped: false })), arrows: [] });
  }
  return out;
}

function arrowScenarios(): Scenario[] {
  const out: Scenario[] = [];
  // Back, then one or two arrows. Each arrow's began may come before or after the Menu end in the facts
  // channel; its key event may be missing (it moved focus) unless it began on the picture (after the grant).
  const variants: { name: string; arrows: { dir: 1 | -1; key: boolean }[] }[] = [
    { name: 'R', arrows: [{ dir: 1, key: true }] },
    { name: 'R-nokey', arrows: [{ dir: 1, key: false }] },
    { name: 'RR', arrows: [{ dir: 1, key: true }, { dir: 1, key: true }] },
    { name: 'RL', arrows: [{ dir: 1, key: true }, { dir: -1, key: true }] },
  ];
  for (const v of variants) for (const beforeEnd of [false, true]) {
    if (beforeEnd && v.arrows.length > 1) continue;
    const t = (dir: number) => (dir === 1 ? 'right' : 'left');
    const facts: Ev[] = [ev('facts', 'B1', p => p.fact(1, 'menu', 'began'))];
    const arrowFacts = v.arrows.flatMap((a, i) => {
      const id = 10 + i;
      // Its origin is where focus was when it began: a control while the controls are up, else the picture.
      // React Native's key event names the same control (focus cannot move while it is down).
      return [ev('facts', `a${id}B`, (p, st) => { st.set(`o${id}`, p.visible() ? 'player-close' : 'player-stage-input'); p.fact(id, t(a.dir), 'began', st.get(`o${id}`)); }),
        ev('facts', `a${id}E`, (p, st) => p.fact(id, t(a.dir), 'ended', st.get(`o${id}`)))];
    });
    if (beforeEnd) facts.push(arrowFacts[0], ev('facts', 'E1', p => p.fact(1, 'menu', 'ended')), arrowFacts[1]);
    else facts.push(ev('facts', 'E1', p => p.fact(1, 'menu', 'ended')), ...arrowFacts);
    // A key event that arrives before its press's began (another channel) names where focus was then.
    const keys = v.arrows.flatMap((a, i) => (a.key ? [ev('keys', `k${10 + i}`, (p, st) => p.key(t(a.dir), st.get(`o${10 + i}`) ?? (p.visible() ? 'player-close' : 'player-stage-input')))] : []));
    const channels: Ev[][] = [facts, [ev('nav', 'N1', p => p.N())], [ev('focus', 'G', p => p.grant())]];
    if (keys.length) channels.push(keys);
    out.push({
      family: `back+${v.name}${beforeEnd ? ' began with Menu down' : ''}`,
      channels, menus: [{ cancelled: false, scoped: true }],
      arrows: v.arrows.map((a, i) => ({ label: `a${10 + i}`, dir: a.dir, key: a.key })),
      constraint: o => {
        const g = pos(o, 'G');
        if (g < pos(o, 'E1')) return false;
        for (let i = 0; i < v.arrows.length; i += 1) {
          const b = pos(o, `a${10 + i}B`), e = pos(o, `a${10 + i}E`), k = pos(o, `k${10 + i}`);
          if (b < g && g < e) return false;
          // A key event follows its own press's began natively; across channels it may arrive earlier, but
          // an arrow begun on the picture (after the grant) cannot send its key event before the grant.
          if (b > g && k >= 0 && k < g) return false;
          if (b > g && !v.arrows[i].key) return false;
        }
        return true;
      },
    });
  }
  return out;
}

function run(s: Scenario, order: Ev[], spacing: number) {
  const p = watchPlayer();
  const st = new Map<string, string>();
  for (const e of order) { e.run(p, st); p.advance(spacing); }
  p.advance(5000);
  return p;
}

function check(s: Scenario, order: Ev[]): string[] {
  const a = run(s, order, 10);
  const b = run(s, order, 2000);
  const causes: string[] = [];
  const outcome = (p: ReturnType<typeof watchPlayer>) => JSON.stringify({ d: p.dispositions(), e: p.out.exits, s: p.out.seeks, n: p.out.navigation });
  if (outcome(a) !== outcome(b)) causes.push('clock changes the outcome');
  for (const p of [a]) {
    const live = s.menus.filter(m => !m.cancelled).length;
    const closed = p.out.exits + p.out.pops > 0;
    if (s.menus.every(m => m.cancelled) && p.dispositions() > 0) causes.push('a cancelled press acted');
    else if (p.dispositions() > live) causes.push('a press acted twice');
    else if (!closed && p.dispositions() < live) causes.push(s.menus.some(m => !m.scoped) ? 'trap: a press outside the scope did nothing' : 'a press did nothing');
    // An arrow is judged only while the route stayed (a press that acted twice and exited is its own cause).
    if (s.arrows.length && !closed) {
      const labels = order.map(e => e.label);
      const g = labels.indexOf('G');
      const e1 = labels.indexOf('E1');
      let seeks = 0;
      let navigation = 0;
      for (const arrow of s.arrows) {
        const began = labels.indexOf(`${arrow.label}B`);
        const facts = order.filter(e => e.ch === 'facts').map(e => e.label);
        const beforeEnd = facts.indexOf(`${arrow.label}B`) < facts.indexOf('E1');
        if (began > g) seeks += 1;
        else if (beforeEnd) navigation += arrow.key ? 1 : 0;
        else seeks += 1;
        void e1;
      }
      if (p.out.seeks.length > seeks || p.out.navigation.length > navigation) causes.push('an arrow handled twice');
      else if (p.out.seeks.length < seeks || p.out.navigation.length < navigation) causes.push('an arrow lost');
    }
  }
  return causes;
}

test.failing('the generated sweep finds no violation (marked failing: it reports what fails today)', () => {
  const groups = new Map<string, { count: number; example: string }>();
  let total = 0;
  let failing = 0;
  for (const s of [...menuScenarios(), ...arrowScenarios()]) {
    for (const order of merges(s.channels)) {
      if (s.constraint && !s.constraint(order)) continue;
      total += 1;
      const causes = check(s, order);
      if (!causes.length) continue;
      failing += 1;
      for (const cause of causes) {
        const key = `${cause} | ${s.family}`;
        const g = groups.get(key);
        if (g) g.count += 1;
        else {
          const p = run(s, order, 10);
          groups.set(key, { count: 1, example: `${order.map(e => e.label).join(' ')}  ->  ${p.out.log.join(', ')}` });
        }
      }
    }
  }
  const lines = [`sweep: ${total} orderings, ${failing} failing`];
  for (const [key, g] of [...groups.entries()].sort((x, y) => y[1].count - x[1].count)) lines.push(`  ${g.count}  ${key}\n       e.g. ${g.example}`);
  console.log(lines.join('\n'));
  expect(failing).toBe(0);
});
