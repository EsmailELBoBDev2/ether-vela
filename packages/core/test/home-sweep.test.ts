// A generated sweep over Home's read orderings (vela#168). Each fixture is a Home on show, a set of
// compound operations (a stop with its reconcile, a load, a Home page, a row page, a shelf found
// again, a viewer change made here or through the catalogue, the clock passing a stop's lifetime)
// and the releases of the reads they start, with the order constraints between them. Every order
// allowed by the constraints is run against a scripted server and checked after every operation by
// a small reference model, written here apart from Home's own rules:
// - one copy of a title on any shelf, and one Continue shelf unless the server sent more;
// - a stopped title is drawn at its stop's place until a successful read that started after that
//   stop settled carries it elsewhere (an undated server place never rolls it back sooner);
// - a stopped title drawn on its shelf stays there until a successful full or shelf read that
//   started after the stop settled leaves it out;
// - a title removed or marked played after its stop does not come back, and one finished here is
//   not drawn in progress, unless a successful read that started after that change lists it;
// - a change waiting on the server, or taken, is drawn until a read started after it brings the
//   title where the change acts;
// - at most one progress revision per operation, and in all one per reconcile answered while it was
//   current;
// - once every read has answered, each stopped title on its shelf when stopped, or listed there by
//   any read that landed after the stop, is drawn at its place unless a read that started after the
//   stop settled says otherwise; a page's other cards stay drawn or reachable by the shelf's cursor;
//   and after a final load Home is the server's.
// VELA_HOME_SWEEP=1 runs all variants.
import { expect, test } from 'bun:test';
import { HOME_SLOW_MS, Home, LEDGER_MS, initialHome } from '../src/store/home';
import { StateBox, idle } from '../src/store/state';
import type { VelaState } from '../src/store';
import { Session } from '../src/store/session';
import { Catalogue } from '../src/store/catalogue';
import type { Change } from '../src/store/watch-state';
import type { Bootstrap } from '../src/wire';

const FULL = process.env.VELA_HOME_SWEEP === '1';
const REPORT = process.env.HOME_SWEEP_REPORT === '1';

// ---------- server data ----------
const title = (id: string, positionSeconds: number, watch: Record<string, unknown> = {}) => ({
  id, kind: 'movie', name: id, summary: '', genres: [], durationSeconds: 100,
  artwork: [], watch: { positionSeconds, played: false, favorite: false, watchlisted: false, ...watch },
});
type Place = [string, number] | [string, number, Record<string, unknown>];
const items = (places: Place[]) => places.map(([id, at, watch]) => ({ id: `entry:${id}`, kind: 'title', title: title(id, at, watch), receiptToken: '' }));
const row = (id: string, purpose: string, places: Place[], cursor?: string) => ({
  id, name: purpose === 'continue' ? 'Continue Watching' : id, purpose, receiptToken: '',
  continuation: cursor ? 'more' : 'exhausted', ...(cursor ? { nextCursor: cursor } : {}), items: items(places),
});
const home = (rows: unknown[], nextCursor?: string) => ({
  viewer: { id: 'v', name: 'Viewer' }, heroes: [], rows, defaultSkinId: 'cinematic',
  capabilities: { skins: [], features: {} }, ...(nextCursor ? { nextCursor } : {}),
}) as unknown as Bootstrap;
const latest = () => row('latest', 'recommendation', [['latest', 0]]);
const stale = () => row('stale', 'recommendation', [['stale', 0]]);
const ordinary = () => row('ordinary', 'recommendation', [['ordinary', 0]]);
const nextUp = (at: number) => row('next-up', 'nextUp', [['episode', at]]);

// ---------- harness ----------
type Kind = 'ambient' | 'load' | 'shelf' | 'rowpage' | 'page';
const resolvers = () => Promise.withResolvers<unknown>();
/** A read the scripted server holds: its kind, the row it asks for, and the step it was asked at (its start). */
interface Gate { kind: Kind; id?: string; step: number; owner?: string; answered: boolean; answer: ReturnType<typeof resolvers> }

function harness(first: Bootstrap) {
  const box = new StateBox({ home: initialHome, libraries: idle() } as unknown as VelaState);
  const gates: Gate[] = [];
  const at = { step: -1 };
  let loads = 0;
  const take = (kind: Kind, id?: string) => {
    const gate: Gate = { kind, id, step: at.step, answered: false, answer: resolvers() };
    gates.push(gate);
    return gate.answer.promise;
  };
  const api = {
    home: async (fresh = false) => fresh ? take('ambient') : loads++ ? take('load') : first,
    row: async (id: string, cursor?: string) => take(cursor ? 'rowpage' : 'shelf', id),
    rows: async () => take('page'),
  };
  let reset = () => {};
  Object.assign(api, { namedLibraries: () => new Map(), onLibrariesNamed: () => () => {}, forgetLibraries() {} });
  const session = { epoch: 0, adoptCapabilities: Session.prototype.adoptCapabilities, onReset(fn: () => void) { reset = fn; }, negotiate: async () => {},
    ready: async () => ({ adapter: api, images: async () => undefined }), check() {} } as unknown as Session;
  const clock = { now: 0 };
  const store = new Home(box, session, () => 640, HOME_SLOW_MS, 1, 0, undefined, () => clock.now);
  // Runs until nothing moves: no new read asked and no new Home state for two quiet turns in a row.
  const settle = async () => {
    let quiet = 0;
    for (let turn = 0; turn < 200 && quiet < 2; turn++) {
      const reads = gates.length, state = box.get().home;
      for (let tick = 0; tick < 20; tick++) await Promise.resolve();
      quiet = reads === gates.length && state === box.get().home ? quiet + 1 : 0;
    }
  };
  const answer = (gate: Gate, value: unknown) => {
    if (gate.answered) return;
    gate.answered = true;
    if (value instanceof Error) gate.answer.reject(value);
    else gate.answer.resolve(structuredClone(value));
  };
  return { box, reset() { (session as { epoch: number }).epoch++; reset(); }, home: store, gates, settle, answer, clock, at };
}

/** The catalogue wired to Home as the store wires it, over a server whose answer to the viewer's
 * change waits until released: confirmed changes reach Home, and Home reads again after one. */
function wiredCatalogue(f: ReturnType<typeof harness>) {
  const state = f.box.get() as unknown as Record<string, unknown>;
  f.box.replace({ ...state, titles: {}, related: {}, rows: {}, library: {}, collections: {},
    search: { query: '', generation: 0, fast: { status: 'idle', items: [], error: '', liveChannels: [], liveProgrammes: [] },
      descriptive: { status: 'idle', items: [], error: '', canRetry: false }, ai: { status: 'idle', items: [], error: '' } } } as never);
  const answer = resolvers();
  const adapter = { titleActions: async () => null, setTitleWatch: () => answer.promise };
  const session = { epoch: 0, onReset() {}, key: () => 'k', check() {}, async ready() { return { adapter }; } } as unknown as Session;
  const hooks = 'operation' in f.home ? f.home : (id: string) => (f.home as unknown as { removing(id: string): () => void }).removing(id);
  const catalogue = new Catalogue(f.box, session, () => 640, {}, (id, change) => {
    if (id && change) f.home.changed(id, change);
    void f.home.refresh('mutation');
  }, false, undefined, hooks as never);
  return { catalogue, answer };
}

// ---------- fixtures ----------
interface Stop { id: string; place: number; viewedAt?: string; /** The shelf purpose the title is drawn on (Continue unless said). */ purpose?: string }
interface Context {
  /** Changes applied so far: title to the change's name. */
  changed: Map<string, string>;
}
interface Fixture {
  name: string;
  first: Bootstrap;
  /** Operation names to their constraints (each must come after the listed ones). */
  ops: Record<string, string[]>;
  stops: Record<string, Stop>;
  /** The scripted answer for a read an operation started (by owner) or any other read of a kind (`id`: the row a shelf read asks for). */
  answer(owner: string | undefined, kind: Kind, context: Context, id?: string): unknown;
  /** What the server holds once every read has answered (also the final load). */
  truth(context: Context): Bootstrap;
  /** The Home page's other cards, when the fixture pages Home: they must stay with its cursor. */
  page?: { shelfIds: string[]; others: string[]; cursor: string };
  /** A change operation `X`. */
  change?: { id: string; name: 'removed' | 'marked' | 'finished' | 'favourite' };
  /** Reads (by owner) whose answers carry a place dated after the stops: they may move a title back at once. */
  dated?: string[];
  /** Progress revisions once every read has answered, when not one per current reconcile (a lagging or failed one changes nothing). */
  revisions?: number | ((order: string[]) => number);
  /** Continue shelves the server itself sends. */
  continueShelves?: number;
  /** The viewer's change made through the catalogue (`H`), which the server takes or refuses at `Hr`. */
  mutation?: { id: string; change: Change; name: 'removed' | 'marked' | 'favourite'; refuse?: boolean };
  /** Places titles must be drawn at on Continue once every read has answered. */
  ends?: (order: string[]) => Record<string, number>;
  /** Shelves (by id) and the cards each must hold once every read has answered. */
  shelves?: Record<string, string[]>;
  /** Rows a Home page must leave as the same objects. */
  untouched?: string[];
  /** What every drawn copy of a title must show once every read has answered. */
  copies?: Record<string, { progressSeconds?: number; played?: boolean; favorite?: boolean }>;
}

const A: Stop = { id: 'film', place: 42 };
const B: Stop = { id: 'second', place: 55 };
const E: Stop = { id: 'episode', place: 30, purpose: 'nextUp' };
/** The film stopped again, further on. */
const A2: Stop = { id: 'film', place: 60 };

/** Two first stops whose reconciles overlap, with or without a newer load; B's reads lag or are dated. */
function twoStops(lag: boolean, load: boolean): Fixture {
  const bPlace = lag ? 20 : 55;
  return {
    name: `two first stops${lag ? ', B lagging in every read' : ''}${load ? ', newer load' : ''}`,
    first: home([ordinary()]),
    ops: { sA: [], sB: ['sA'], rA: ['sA'], rB: ['sB'], ...(load ? { L: [], Lr: ['L'] } : {}) },
    stops: { sA: A, sB: B },
    answer(owner, kind) {
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42]]), stale()]);
      if (owner === 'L') return home([latest()]);
      if (kind === 'ambient') return home([row('continue', 'continue', [['second', bPlace], ['film', 42]]), latest()]);
      return undefined;
    },
    truth: () => home([row('continue', 'continue', [['second', 55], ['film', 42]]), latest()]),
  };
}

/** Next Up holds the episode and Home has no Continue shelf; a first stop, then a stop already on Next Up. */
function nextUpStops(load: boolean): Fixture {
  return {
    name: `next up only${load ? ', newer load' : ''}`,
    first: home([nextUp(0)]),
    ops: { sA: [], sB: ['sA'], rA: ['sA'], rB: ['sB'], ...(load ? { L: [], Lr: ['L'] } : {}) },
    stops: { sA: A, sB: E },
    answer(owner, kind) {
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42]]), nextUp(0)]);
      if (owner === 'L') return home([nextUp(0), latest()]);
      if (kind === 'shelf') return nextUp(30);
      if (kind === 'ambient') return home([row('continue', 'continue', [['film', 42]]), nextUp(30)]);
      return undefined;
    },
    truth: () => home([row('continue', 'continue', [['film', 42]]), nextUp(30)]),
  };
}

/** A first stop overtaken by a newer load with a Home cursor; a Home page brings Continue. */
function paged(pagePlace: number, shelfId: string, change?: Fixture['change']): Fixture {
  const gone = (context: Context) => context.changed.has('film');
  return {
    name: `Home page, film at ${pagePlace} on '${shelfId}'${change ? `, film ${change.name}` : ''}`,
    first: home([ordinary()]),
    ops: { sA: [], rA: ['sA'], L: [], Lr: ['L'], P: ['Lr'], Pr: ['P'], ...(change ? { X: ['sA'] } : {}) },
    stops: { sA: A },
    change,
    page: { shelfIds: [shelfId], others: ['after'], cursor: 'continue-2' },
    answer(owner, kind, context) {
      // The stop's own read lists Continue as the server holds it, from an older layout.
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42], ['after', 9]], 'continue-2'), stale()]);
      if (owner === 'L') return home([latest()], 'home-2');
      if (owner === 'P' || kind === 'page') return { items: [row(shelfId, 'continue', [['film', pagePlace], ['after', 9]], 'continue-2')], continuation: 'exhausted' };
      if (kind === 'ambient') return this.truth(context);
      if (kind === 'rowpage') return { ...row(shelfId, 'continue', [['after', 9]]), continuation: 'exhausted' };
      return undefined;
    },
    truth: context => home([latest(), row(shelfId, 'continue', [...(gone(context) ? [] : [['film', 42] as Place]), ['after', 9]], 'continue-2')]),
  };
}

/** Continue is paged; the film on it is stopped further on while its next row page carries it at an older place. */
function rowPaging(): Fixture {
  return {
    name: 'row page with a lagging place',
    first: home([row('continue', 'continue', [['film', 10], ['other', 5]], 'c2')]),
    ops: { sA: [], rA: ['sA'], R: [], Rr: ['R'] },
    stops: { sA: A },
    page: { shelfIds: ['continue'], others: ['other', 'more'], cursor: '' },
    answer(owner, kind) {
      if (owner === 'A' || kind === 'shelf') return row('continue', 'continue', [['film', 42], ['other', 5]], 'c2');
      if (owner === 'R' || kind === 'rowpage') return { ...row('continue', 'continue', [['film', 20], ['more', 3]]), continuation: 'exhausted' };
      if (kind === 'ambient') return home([row('continue', 'continue', [['film', 42], ['other', 5], ['more', 3]])]);
      return undefined;
    },
    truth: () => home([row('continue', 'continue', [['film', 42], ['other', 5], ['more', 3]])]),
  };
}

const D = (minute: number) => new Date(Date.UTC(2026, 11, 11, 10, minute)).toISOString();

/** A first stop whose reconcile lags; the clock passes the stop's lifetime before a newer load lists the lagging place. */
function expiry(): Fixture {
  const lagging = (more: unknown[] = []) => home([row('continue', 'continue', [['film', 20]]), ...more]);
  return {
    name: 'lagging reconcile, clock past the stop',
    first: home([ordinary()]),
    ops: { sA: [], rA: ['sA'], T: ['sA'], L: ['T'], Lr: ['L'] },
    stops: { sA: A },
    // The reconcile draws the film (one revision) unless the load drew it first, past the stop.
    revisions: order => order.indexOf('Lr') < order.indexOf('rA') ? 0 : 1,
    // The clock does not settle a stop whose reconcile is out: the load wins only when it started
    // after that reconcile answered.
    ends: order => ({ film: order.indexOf('rA') < order.indexOf('L') ? 20 : 42 }),
    answer: (owner, kind) => owner === 'A' ? lagging([stale()]) : owner === 'L' || kind === 'ambient' ? lagging([latest()]) : undefined,
    truth: () => lagging([latest()]),
  };
}

/** A first stop whose reconcile is still out when the clock passes its lifetime; a load started
 * after the clock lists an older place, then the reconcile answers with the stop's place. */
function expiryHeld(): Fixture {
  const at = (place: number, more: unknown[]) => home([row('continue', 'continue', [['film', place]]), ...more]);
  return {
    name: 'reconcile out past the clock',
    first: home([ordinary()]),
    ops: { sA: [], rA: ['sA'], T: ['sA'], L: ['T'], Lr: ['L'] },
    stops: { sA: A },
    ends: order => ({ film: order.indexOf('rA') < order.indexOf('L') ? 20 : 42 }),
    answer: (owner, kind) => owner === 'A' ? at(42, [stale()]) : owner === 'L' || kind === 'ambient' ? at(20, [latest()]) : undefined,
    truth: () => at(20, [latest()]),
  };
}

/** A dated stop; a newer read carries the title at an older place dated later (another device). */
function otherDevice(): Fixture {
  const at = (place: number, minute: number, more: unknown[]) => home([row('continue', 'continue', [['film', place, { lastViewedAt: D(minute) }]]), ...more]);
  return {
    name: 'another device moves the title back later',
    first: home([ordinary()]),
    ops: { sA: [], rA: ['sA'], L: [], Lr: ['L'] },
    stops: { sA: { ...A, viewedAt: D(10) } },
    dated: ['L'],
    answer: (owner, kind) => owner === 'A' ? at(42, 10, [stale()]) : owner === 'L' || kind === 'ambient' ? at(5, 20, [latest()]) : undefined,
    truth: () => at(5, 20, [latest()]),
  };
}

/** A reconcile whose reads all fail; a newer load lists the title at an older place. */
function failing(): Fixture {
  const lagging = home([row('continue', 'continue', [['film', 20]]), latest()]);
  return {
    name: 'reconcile retries run out',
    first: home([ordinary()]),
    ops: { sA: [], rA: ['sA'], L: [], Lr: ['L'] },
    stops: { sA: A },
    revisions: 0,
    answer: owner => owner === 'L' ? lagging : new Error('unavailable'),
    truth: () => lagging,
  };
}

/** The server sends two Continue shelves; a stop on one of them. */
function twoShelves(): Fixture {
  const both = (place: number, more: unknown[] = []) => home([row('continue', 'continue', [['film', place]]), row('continue-tv', 'continue', [['show-ep', 5]]), ...more]);
  return {
    name: 'two Continue shelves from the server',
    first: both(10),
    ops: { sA: [], rA: ['sA'], L: [], Lr: ['L'] },
    stops: { sA: A },
    continueShelves: 2,
    answer: (owner, kind) => owner === 'A' || owner === 'L' || kind === 'ambient' ? both(42, [latest()]) : kind === 'shelf' ? row('continue', 'continue', [['film', 42]]) : undefined,
    truth: () => both(42, [latest()]),
  };
}

/** A first stop a newer load overtakes, so the film is drawn only because the stop's own read
 * listed it; then a removal and an unrelated viewer change, with no read in flight. */
function memberRemoved(name: 'removed' | 'marked'): Fixture {
  const gone = (context: Context) => context.changed.has('film');
  return {
    name: `a member ${name}, then an unrelated change`,
    first: home([ordinary()]),
    ops: { sA: [], rA: ['sA'], L: ['sA'], Lr: ['L'], X: ['sA'], O: ['X'] },
    stops: { sA: A },
    change: { id: 'film', name },
    answer(owner, kind, context) {
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42]]), stale()]);
      if (owner === 'L') return home([latest()]);
      if (kind === 'ambient') return this.truth(context);
      return undefined;
    },
    truth: context => home([...(gone(context) ? [] : [row('continue', 'continue', [['film', 42]])]), latest()]),
  };
}

/** The same overtaken first stop; once it settled, the clock passes its lifetime and something that
 * is not a full read happens (a Home page, a stop of another title), or the film is stopped again. */
function memberLater(then: 'page' | 'stop' | 'again'): Fixture {
  const later: Record<string, string[]> = then === 'page' ? { T: ['rA', 'Lr'], P: ['T'], Pr: ['P'] }
    : then === 'stop' ? { T: ['rA', 'Lr'], sB: ['T'], rB: ['sB'] } : { sC: ['rA', 'Lr'], rC: ['sC'] };
  const film = (context: Context) => context.changed.has('again') ? 60 : 42;
  return {
    name: then === 'again' ? 'a member stopped again' : `a member past its lifetime, then ${then === 'page' ? 'a Home page' : 'another stop'}`,
    first: home([ordinary()]),
    ops: { sA: [], rA: ['sA'], L: ['sA'], Lr: ['L'], ...later },
    stops: { sA: A, sB: B, sC: A2 },
    // The other title's reads all fail: no full read lands after the clock.
    ...(then === 'stop' ? { revisions: 1 } : {}),
    answer(owner, kind, context) {
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42]]), stale()]);
      if (owner === 'L') return home([latest()], 'home-2');
      if (owner === 'P' || kind === 'page') return { items: [row('more', 'recommendation', [['more', 0]])], continuation: 'exhausted' };
      if (then === 'stop') return new Error('unavailable');
      if (owner === 'C') context.changed.set('again', 'stopped');
      if (kind === 'shelf') return row('continue', 'continue', [['film', film(context)]]);
      if (kind === 'ambient') return this.truth(context);
      return undefined;
    },
    truth: context => home([row('continue', 'continue', [['film', film(context)]]), latest()], 'home-2'),
  };
}

/** A See all asks for its shelf found again (resolveRow): a Home read whose answer is older than a
 * stop or a mark made while it was out, and re-mints the shelf. */
function resolved(change?: Fixture['change']): Fixture {
  const shown = (place: number, context: Context) => home([row('continue-new', 'continue',
    [...(context.changed.has('film') ? [] : [['film', place] as Place]), ['other', 5]]), ordinary()]);
  return {
    name: `a shelf found again${change ? `, film ${change.name}` : ', film stopped'}`,
    first: home([row('continue', 'continue', [['film', 10], ['other', 5]]), ordinary()]),
    ops: change ? { V: [], Vr: ['V'], X: [] } : { V: [], Vr: ['V'], sA: [], rA: ['sA'] },
    stops: change ? {} : { sA: A },
    change,
    answer(owner, kind, context, id) {
      if (owner === 'V') return home([row('continue-new', 'continue', [['film', 20], ['other', 5]]), ordinary()]);
      if (kind === 'shelf') return row(id ?? 'continue', 'continue', [['film', 42], ['other', 5]]);
      if (kind === 'ambient') return this.truth(context);
      return undefined;
    },
    truth: context => shown(change ? 10 : 42, context),
  };
}

/** A Home page brings Continue shelves while one is shown, under ids of their own: two named alike,
 * or one. Shelves the server sends under distinct ids are distinct; only the same id (or key) is the
 * shown shelf paged on. */
function namedAlike(count: 1 | 2): Fixture {
  const page = count === 2
    ? [row('continue-b', 'continue', [['b1', 1]]), row('continue-c', 'continue', [['c1', 2]])]
    : [row('continue-b', 'continue', [['b1', 1]])];
  return {
    name: count === 2 ? 'a page with two Continue shelves named alike' : 'a page with a second Continue shelf named alike',
    first: home([row('continue', 'continue', [['film', 10]]), ordinary()], 'home-2'),
    ops: { P: [], Pr: ['P'] },
    stops: {},
    continueShelves: count + 1,
    shelves: { continue: ['film'], 'continue-b': ['b1'], ...(count === 2 ? { 'continue-c': ['c1'] } : {}) },
    untouched: ['continue', 'ordinary'],
    answer: (owner, kind) => owner === 'P' || kind === 'page' ? { items: page, continuation: 'exhausted' } : undefined,
    truth: () => home([row('continue', 'continue', [['film', 10]]), ...page, ordinary()]),
  };
}

/** A stop of a title on Continue whose reads all lag; with or without a change waiting on the server. */
function lagging(pending: boolean): Fixture {
  const shown = (place: number) => home([row('continue', 'continue', [['film', place]]), ordinary()]);
  return {
    name: `every read lags${pending ? ', a favourite waiting on the server' : ''}`,
    first: shown(10),
    ops: { ...(pending ? { H: [] } : {}), sA: [], rA: ['sA'] },
    stops: { sA: A },
    ...(pending ? { mutation: { id: 'ordinary', change: { favorite: true }, name: 'favourite' as const } } : {}),
    // Nothing drawn changes: no progress revision either way.
    revisions: 0,
    answer: (_owner, kind) => kind === 'shelf' ? row('continue', 'continue', [['film', 20]]) : kind === 'ambient' ? shown(20) : undefined,
    truth: () => shown(20),
  };
}

/** A change made through the catalogue while a Home page is out: the page carries the title on
 * another shelf; or the change is to a title drawn only because a read listed it on Continue. */
function pendingChange(change: Change, name: 'removed' | 'marked' | 'favourite', refuse: boolean, member = false): Fixture {
  const taken = (context: Context) => context.changed.has('film') && name !== 'favourite';
  const favourite = (context: Context) => context.changed.has('film') && name === 'favourite' ? { favorite: true } : {};
  if (member) return {
    name: `a change to a member${refuse ? ', refused' : ''}`,
    first: home([ordinary()]),
    ops: { sA: [], L: ['sA'], Lr: ['L'], rA: ['Lr'], H: ['rA'], Hr: ['H'], Mr: ['Hr'] },
    stops: { sA: A },
    mutation: { id: 'film', change, name, refuse },
    revisions: refuse || name === 'favourite' ? 1 : 2,
    answer(owner, kind, context) {
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42]]), stale()]);
      if (owner === 'L') return home([latest()]);
      if (kind === 'ambient') return this.truth(context);
      return undefined;
    },
    truth: context => home([row('continue', 'continue', taken(context) ? [] : [['film', 42, favourite(context)]]), latest()]),
  };
  return {
    name: `a ${name} change waiting while a page is out${refuse ? ', refused' : ''}`,
    first: home([row('continue', 'continue', [['film', 10], ['after', 3]]), ordinary()], 'home-2'),
    ops: { H: [], P: [], Pr: ['P'], Hr: ['H'] },
    stops: {},
    mutation: { id: 'film', change, name, refuse },
    // A confirmed removal or mark tells library pages once (catalogue); nothing else changes progress.
    revisions: refuse || name === 'favourite' ? 0 : 1,
    answer(owner, kind, context) {
      if (owner === 'P' || kind === 'page') return { items: [row('recs', 'recommendation', [['film', 10, favourite(context)], ['x', 0]])], continuation: 'exhausted' };
      if (kind === 'ambient') return this.truth(context);
      return undefined;
    },
    truth: context => home([row('continue', 'continue', [...(taken(context) ? [] : [['film', 10, favourite(context)] as Place]), ['after', 3]]), ordinary(),
      row('recs', 'recommendation', [['film', 10, favourite(context)], ['x', 0]])]),
  };
}

/** A Home page is out when the viewer changes the film (or another title's reconcile reads the
 * shelf); a newer read lists the film again; the page then lands with an unrelated shelf only. */
function olderPage(then: 'marked' | 'removed' | 'favourite' | 'shelf'): Fixture {
  const newer = (place: number, watch: Record<string, unknown> = {}) => home([row('continue', 'continue', [['film', place, watch], ['second', 55]]), ordinary(),
    row('recs', 'recommendation', [['film', place, watch]])], 'home-2');
  const shelf = then === 'shelf';
  return {
    name: `an older page after ${shelf ? 'a removal and a shelf read listing the film' : `the film ${then}, a newer load listing it`}`,
    first: home([row('continue', 'continue', [['film', 10], ['second', 5]]), ordinary(), row('recs', 'recommendation', [['film', 10]])], 'home-2'),
    ops: shelf ? { P: [], X: ['P'], sB: ['X'], rB: ['sB'], Pr: ['P'] } : { P: [], X: ['P'], L: ['X'], Lr: ['L'], Pr: ['P'] },
    stops: { sB: B },
    change: { id: 'film', name: shelf ? 'removed' : then },
    ...(shelf ? {} : { revisions: 0 }),
    ends: () => ({ film: shelf ? 42 : 95 }),
    copies: { film: shelf ? { progressSeconds: 42 } : { progressSeconds: 95, played: false, favorite: false } },
    answer(owner, kind) {
      if (owner === 'P' || kind === 'page') return { items: [latest()], continuation: 'exhausted' };
      if (owner === 'L' || kind === 'ambient') return this.truth({ changed: new Map() });
      if (kind === 'shelf') return row('continue', 'continue', [['film', 42], ['second', 55]]);
      return undefined;
    },
    truth: () => shelf ? home([row('continue', 'continue', [['film', 42], ['second', 55]]), ordinary(), row('recs', 'recommendation', [['film', 42]])], 'home-2') : newer(95),
  };
}

/** The film confirmed on Continue at 42; a See all asks for its shelf found again (resolveRow) and
 * a newer load leaves the film out before that read lands listing it; then another title stops. */
function discardedResolve(): Fixture {
  const listing = home([row('continue-new', 'continue', [['film', 42], ['other', 5]]), ordinary()]);
  const without = home([row('continue-new', 'continue', [['other', 5]]), ordinary()]);
  return {
    name: 'an older resolve listing the film after a newer load left it out',
    first: home([row('continue', 'continue', [['film', 10], ['other', 5]]), ordinary()]),
    ops: { sA: [], rA: ['sA'], V: ['rA'], L: ['V'], Lr: ['L'], Vr: ['Lr'], sB: ['Vr'], rB: ['sB'] },
    stops: { sA: A, sB: { id: 'other', place: 30 } },
    revisions: 2,
    answer(owner, kind, _context, id) {
      if (owner === 'V') return listing;
      if (owner === 'L' || kind === 'ambient') return without;
      if (kind === 'shelf') return id === 'continue-new' ? row('continue-new', 'continue', [['other', 30]]) : row('continue', 'continue', [['film', 42], ['other', 5]]);
      return undefined;
    },
    truth: () => home([row('continue-new', 'continue', [['other', 30]]), ordinary()]),
  };
}

/** The film on Continue before it is stopped (from the first Home, or from a load that started
 * before the stop); its reconcile reads all fail and a newer read leaves the film out. */
function alreadyMember(from: 'first' | 'load'): Fixture {
  const lagging = home([latest(), ordinary()]);
  return {
    name: from === 'first' ? 'a stop of a title already on Continue, a newer load without it' : 'a stop after a load listing the title, a newer read without it',
    first: from === 'first' ? home([row('continue', 'continue', [['film', 10]]), ordinary()]) : home([ordinary()]),
    ops: from === 'first' ? { sA: [], rA: ['sA'], L: ['sA'], Lr: ['L'] } : { L: [], sA: ['L'], Lr: ['sA'], rA: ['sA'], V: ['Lr'], Vr: ['V'] },
    stops: { sA: A },
    revisions: 0,
    answer(owner) {
      if (owner === 'L') return from === 'first' ? lagging : home([row('continue', 'continue', [['film', 10]]), latest()]);
      if (owner === 'V') return lagging;
      return new Error('unavailable');
    },
    truth: () => lagging,
  };
}

/** A load starts, then a title on Continue (from the first Home, or reached by Continue's row page)
 * is stopped; the load lands without the title. Its reconcile answers, or all its reads fail. */
function olderLoadWithout(from: 'first' | 'rowpage'): Fixture {
  const first = from === 'first' ? home([row('continue', 'continue', [['film', 10], ['x', 3]]), ordinary()])
    : home([row('continue', 'continue', [['x', 3], ['y', 2]], 'c2'), ordinary()]);
  const without = from === 'first' ? home([row('continue', 'continue', [['x', 3]]), latest()]) : home([row('continue', 'continue', [['x', 3], ['y', 2]], 'c2'), latest()]);
  return {
    name: from === 'first' ? 'a load out when a title on Continue is stopped lands without it' : 'a load out when a title reached by a row page is stopped lands without it, reads failing',
    first,
    ops: from === 'first' ? { L: [], sA: ['L'], Lr: ['sA'], rA: ['sA'] } : { R: [], Rr: ['R'], L: ['Rr'], sA: ['L'], Lr: ['sA'], rA: ['sA'] },
    stops: { sA: A },
    ...(from === 'first' ? { ends: () => ({ film: 42 }) } : { revisions: 0 }),
    answer(owner, kind) {
      if (owner === 'R' || kind === 'rowpage') return { ...row('continue', 'continue', [['film', 10]]), continuation: 'exhausted' };
      if (owner === 'L') return without;
      if (from === 'rowpage') return new Error('unavailable');
      if (kind === 'shelf') return row('continue', 'continue', [['film', 42], ['x', 3]]);
      if (kind === 'ambient') return this.truth({ changed: new Map() });
      return undefined;
    },
    truth: () => from === 'first' ? home([row('continue', 'continue', [['film', 42], ['x', 3]]), latest()]) : without,
  };
}

/** A removal waiting on the server while another title's reconcile reads Home, which still lists the film on Continue. */
function removalWhileAnotherReads(): Fixture {
  const listing = (context: Context) => home([row('continue', 'continue', [...(context.changed.has('film') ? [] : [['film', 10] as Place]), ['after', 3], ['second', 55]]), ordinary()]);
  return {
    name: 'a removal waiting while another title\'s Home read lists the film',
    first: home([row('continue', 'continue', [['film', 10], ['after', 3]]), ordinary()]),
    ops: { H: [], sB: ['H'], rB: ['sB'], Hr: ['H'] },
    stops: { sB: B },
    mutation: { id: 'film', change: { continueWatching: false }, name: 'removed' },
    // The other title's reconcile, and the confirmed removal telling library pages once.
    revisions: 2,
    answer(_owner, kind, context) {
      if (kind === 'ambient') return listing(context);
      return undefined;
    },
    truth: context => listing(context),
  };
}

/** a page card outside the temporary shelf (`after`) changed, or stopped, while the page is out. */
function pagedAfter(kind: 'removed' | 'marked' | 'finished' | 'stopped', expire = false): Fixture {
  const gone = (context: Context) => context.changed.has('after') && kind !== 'stopped';
  const after = (context: Context): Place[] => gone(context) ? [] : [['after', kind === 'stopped' ? 55 : 9]];
  return {
    name: `Home page, after ${kind}${expire ? ', the clock past the stop first' : ''}`,
    first: home([ordinary()]),
    ops: expire
      ? { sA: [], rA: ['sA'], L: [], Lr: ['L'], T: ['rA', 'Lr'], P: ['T'], Pr: ['P'], ...(kind === 'stopped' ? { sB: ['P'], rB: ['sB'] } : { X: ['P'] }) }
      : { sA: [], rA: ['sA'], L: [], Lr: ['L'], P: ['Lr'], Pr: ['P'], ...(kind === 'stopped' ? { sB: ['sA'], rB: ['sB'] } : { X: ['sA'] }) },
    stops: { sA: A, sB: { id: 'after', place: 55 } },
    change: kind === 'stopped' ? undefined : { id: 'after', name: kind },
    page: { shelfIds: ['continue'], others: ['after'], cursor: 'continue-2' },
    answer(owner, k, context) {
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42], ['after', 9]], 'continue-2'), stale()]);
      if (owner === 'L') return home([latest()], 'home-2');
      if (owner === 'P' || k === 'page') return { items: [row('continue', 'continue', [['film', 42], ['after', 9]], 'continue-2')], continuation: 'exhausted' };
      if (k === 'shelf') return row('continue', 'continue', [['film', 42], ...after(context)], 'continue-2');
      if (k === 'ambient') return this.truth(context);
      return undefined;
    },
    truth: context => home([latest(), row('continue', 'continue', [['film', 42], ...after(context)], 'continue-2')]),
  };
}

/** a reconcile brings back two keyed Continue shelves (B's, then A's); a page completes A's with another card. */
function twoTemporary(): Fixture {
  const keyed = (id: string, key: string, places: Place[], cursor?: string) => ({ ...row(id, 'continue', places, cursor), key });
  const a = (context: Context) => keyed('continue-a', 'ka', [['film', 42], ['x', 9]], 'ca-2');
  return {
    name: 'two temporary shelves, a page completes the second',
    first: home([ordinary()]),
    ops: { sA: [], sB: ['sA'], rA: ['sA'], rB: ['sB'], L: [], Lr: ['L'], P: ['Lr'], Pr: ['P'] },
    stops: { sA: A, sB: B },
    continueShelves: 2,
    page: { shelfIds: ['continue-a'], others: ['x'], cursor: 'ca-2' },
    answer(owner, k, context, id) {
      if (owner === 'A') return home([keyed('continue-a', 'ka', [['film', 42]]), stale()]);
      if (owner === 'L') return home([latest()], 'home-2');
      if (owner === 'P' || k === 'page') return { items: [a(context)], continuation: 'exhausted' };
      if (k === 'shelf') return id === 'continue-a' ? a(context) : keyed('continue-b', 'kb', [['second', 55]]);
      if (k === 'ambient') return home([keyed('continue-b', 'kb', [['second', 55]]), keyed('continue-a', 'ka', [['film', 42]]), stale()]);
      return undefined;
    },
    truth: context => home([latest(), keyed('continue-b', 'kb', [['second', 55]]), a(context)]),
  };
}

/** a page that lists one card twice on the Continue shelf it completes. */
function duplicatePage(): Fixture {
  return {
    name: 'a page listing a card twice',
    first: home([ordinary()]),
    ops: { sA: [], rA: ['sA'], L: [], Lr: ['L'], P: ['Lr'], Pr: ['P'] },
    stops: { sA: A },
    answer(owner, k, context) {
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42]]), stale()]);
      if (owner === 'L') return home([latest()], 'home-2');
      if (owner === 'P' || k === 'page') return { items: [row('continue', 'continue', [['film', 42], ['x', 9], ['x', 9]], 'continue-2')], continuation: 'exhausted' };
      if (k === 'ambient') return this.truth(context);
      return undefined;
    },
    truth: () => home([latest(), row('continue', 'continue', [['film', 42], ['x', 9]], 'continue-2')]),
  };
}

/** stop A, then remove or mark A through the catalogue with the request still waiting, stop B, a newer load; B's read lists both. */
function pendingBatch(name: 'removed' | 'marked', refuse = false): Fixture {
  const taken = (context: Context) => context.changed.has('film');
  return {
    name: `two stops, A ${name} and waiting on the server, B's read lists both${refuse ? ', refused' : ''}`,
    first: home([ordinary()]),
    ops: { sA: [], H: ['sA'], sB: ['H'], rA: ['sA'], rB: ['sB'], L: ['sB'], Lr: ['L'], Hr: ['H'] },
    stops: { sA: A, sB: B },
    revisions: order => (order.indexOf('rA') < order.indexOf('sB') ? 2 : 1) + (refuse ? 0 : 1),
    mutation: { id: 'film', change: name === 'removed' ? { continueWatching: false } : { played: true }, name, refuse },
    answer(owner, k, context) {
      if (owner === 'A') return home([row('continue', 'continue', [['film', 42]]), stale()]);
      if (owner === 'B') return home([row('continue', 'continue', [['second', 55], ['film', 42]]), stale()]);
      if (owner === 'L') return home([latest()]);
      if (k === 'ambient') return this.truth(context);
      return undefined;
    },
    truth: context => home([row('continue', 'continue', [['second', 55], ...(taken(context) ? [] : [['film', 42] as Place])]), latest()]),
  };
}

/** a page is asked for; `after` is finished here while it is out (no reconcile), the clock passes a stop's lifetime, the page lands listing it. */
function finishDuringPage(): Fixture {
  const base = pagedAfter('finished');
  return { ...base, name: 'Home page, after finished while it is out, then the clock past the stop',
    ops: { sA: [], rA: ['sA'], L: [], Lr: ['L'], P: ['Lr'], X: ['P'], T: ['X'], Pr: ['T'] } };
}

/** a page is asked for; `after` is removed through the catalogue while it is out, with the request still waiting. */
function pendingDuringPage(refuse = false): Fixture {
  const base = pagedAfter('removed');
  const gone = (context: Context) => context.changed.has('after');
  return { ...base, name: `Home page, after removed and waiting on the server while it is out${refuse ? ', refused' : ''}`, change: undefined,
    ops: { sA: [], rA: ['sA'], L: [], Lr: ['L'], P: ['Lr'], H: ['P'], Pr: ['H'], Hr: ['H'] },
    revisions: refuse ? 1 : 2,
    mutation: { id: 'after', change: { continueWatching: false }, name: 'removed', refuse },
    answer(owner, k, context, id) {
      if (k === 'ambient' && owner !== 'A') return this.truth(context);
      return base.answer.call(this, owner, k, context, id);
    },
    truth: context => home([latest(), row('continue', 'continue', [['film', 42], ...(gone(context) ? [] : [['after', 9] as Place])], 'continue-2')]) };
}

/** like the one above, but the removal is of `film` (on the temporary shelf), and the server refuses it. */
function refusedFilmDuringPage(): Fixture {
  const base = pendingDuringPage(true);
  return { ...base, name: 'Home page, film removed and waiting on the server while it is out, refused',
    mutation: { id: 'film', change: { continueWatching: false }, name: 'removed', refuse: true } };
}

function fixtures(): { family: string; fixtures: Fixture[] }[] {
  const extra = [pagedAfter('removed'), pagedAfter('marked'), pagedAfter('finished'), pagedAfter('stopped'),
    ...(['removed', 'marked', 'finished', 'stopped'] as const).map(kind => pagedAfter(kind, true)), twoTemporary(), duplicatePage(),
    pendingBatch('removed'), pendingBatch('marked'), finishDuringPage(), pendingDuringPage(), pendingBatch('removed', true), pendingDuringPage(true), refusedFilmDuringPage()];
  const changes = [undefined, { id: 'film', name: 'removed' }, { id: 'film', name: 'marked' }, { id: 'film', name: 'finished' }] as const;
  return [
    { family: 'overlapping changes', fixtures: extra },
    { family: 'two first stops', fixtures: [twoStops(false, true), twoStops(true, true), twoStops(true, false), ...(FULL ? [twoStops(false, false)] : [])] },
    { family: 'next up only', fixtures: [nextUpStops(false), ...(FULL ? [nextUpStops(true)] : [])] },
    { family: 'Home page', fixtures: [
      ...changes.map(change => paged(42, 'continue', change as Fixture['change'])), paged(20, 'continue'), paged(42, 'continue-new'),
      ...(FULL ? [...changes.slice(1).map(change => paged(20, 'continue', change as Fixture['change'])), paged(20, 'continue-new')] : []),
    ] },
    { family: 'row page', fixtures: [rowPaging()] },
    { family: 'clock, other device, failures, two shelves', fixtures: [expiry(), expiryHeld(), otherDevice(), failing(), twoShelves()] },
    { family: 'a member removed, then an unrelated change', fixtures: [memberRemoved('removed'), ...(FULL ? [memberRemoved('marked')] : [])] },
    { family: 'a member past its lifetime or stopped again', fixtures: [memberLater('page'), memberLater('stop'), memberLater('again')] },
    { family: 'a shelf found again', fixtures: [resolved(), resolved({ id: 'film', name: 'marked' }), ...(FULL ? [resolved({ id: 'film', name: 'removed' })] : [])] },
    { family: 'Continue shelves named alike', fixtures: [namedAlike(2), namedAlike(1)] },
    { family: 'a lagging reconcile and a change waiting', fixtures: [lagging(false), lagging(true)] },
    { family: 'an older page over newer cards', fixtures: [olderPage('marked'), olderPage('removed'), olderPage('favourite'), olderPage('shelf')] },
    { family: 'membership a newer read denied, or held before the stop', fixtures: [discardedResolve(), alreadyMember('first'), alreadyMember('load'),
      olderLoadWithout('first'), olderLoadWithout('rowpage')] },
    { family: 'changes waiting on the server', fixtures: [
      pendingChange({ continueWatching: false }, 'removed', false), pendingChange({ played: true }, 'marked', true),
      pendingChange({ favorite: true }, 'favourite', false, true), pendingChange({ continueWatching: false }, 'removed', false, true), removalWhileAnotherReads(),
      ...(FULL ? [pendingChange({ continueWatching: false }, 'removed', true), pendingChange({ played: true }, 'marked', false)] : []),
    ] },
  ];
}

// ---------- orders ----------
function orders(ops: Record<string, string[]>): string[][] {
  const names = Object.keys(ops);
  const out: string[][] = [];
  const walk = (done: string[]) => {
    if (done.length === names.length) { out.push(done); return; }
    for (const name of names) if (!done.includes(name) && ops[name]!.every(need => done.includes(need))) walk([...done, name]);
  };
  walk([]);
  return out;
}

// ---------- one run ----------
interface Failure { cause: string; fixture: string; order: string[]; at: string; detail: string }
/** A read's answer as it landed: when its read started, whether it succeeded, whether it was a full
 * Home read, and the titles it listed (anywhere, and on Continue). */
interface Landed { owner?: string; kind: Kind; id?: string; start: number; ok: boolean; full: boolean; adopted?: boolean; ids: Set<string>; continuing: Set<string> }

const listed = (answer: unknown) => {
  const value = (answer ?? {}) as { rows?: unknown[]; items?: unknown[]; purpose?: string };
  const rows = (value.rows ?? (value.purpose ? [value] : value.items ?? [])) as { purpose?: string; items?: { title?: { id: string; watch?: { positionSeconds: number } } }[] }[];
  const all = (filter: (purpose?: string) => boolean) => rows.filter(row => filter(row.purpose)).flatMap(row => (row.items ?? []).flatMap(item => item.title ? [item.title] : []));
  return { all: all(() => true), continuing: all(purpose => purpose === 'continue'), progress: all(purpose => purpose === 'continue' || purpose === 'nextUp') };
};

async function run(fixture: Fixture, order: string[]): Promise<Failure[]> {
  const collected: Failure[] = [];
  const f = harness(fixture.first);
  await f.home.ensure();
  const wired = fixture.mutation && wiredCatalogue(f);
  const context: Context = { changed: new Map() };
  // Reference state.
  const stopped = new Map<string, { place: number; at: number; settledAt?: number; settledBy?: string; reconcile: string; purpose: string }>();
  const changedAt = new Map<string, number>();
  const landed: Landed[] = [];
  let currentReconciles = 0;
  let lastStop = -1, lastChange = -1;
  let pageApplied = false;
  // The layout a page belongs to: the newest full read adopted when it started. A page whose layout
  // a newer adopted full read replaced before it landed may be dropped.
  let layout = -1, pageLayout = -1;
  let datedLanded = false;
  // The viewer's change through the catalogue: waiting from `H`, then taken (`Hr`) or refused.
  let pending = false, taken = -1, made = -1;
  /** A successful read that started after the stop settled and carries the title (a full read, or one listing it) may move it back. */
  const mayMoveBack = (id: string, stop: { settledAt?: number; reconcile: string }) => datedLanded || landed.some(read => read.ok
    && read.owner !== stop.reconcile && stop.settledAt !== undefined && read.start > stop.settledAt && (read.full || read.ids.has(id)));
  /** The shelf each stopped title was last drawn on. */
  const drawnShelf = new Map<string, string>();
  /** Only a successful read that started after the stop settled and covers its shelf (a full read, or a read of the shelf it was drawn on) may take it off. */
  const mayDrop = (id: string, stop: { settledAt?: number; settledBy?: string; reconcile: string }) => datedLanded || landed.some(read => read.ok
    && stop.settledAt !== undefined && ((read.owner === stop.settledBy && !read.ids.has(id)) || (read.owner !== stop.reconcile && read.start > stop.settledAt))
    && (read.full || (read.kind === 'shelf' && read.id === drawnShelf.get(id))));
  /** A full read adopted as the layout that started after the stop settled and left the title off Continue, with no read started after it listing the title there. */
  const leftOut = (id: string, stop: { at: number; settledAt?: number }) => landed.some(read => read.ok && read.full && read.adopted && stop.settledAt !== undefined
    && read.start > stop.settledAt && !read.continuing.has(id) && !landed.some(other => other.ok && other.start > read.start && other.continuing.has(id)));
  /** A successful read that started after the change and lists the title on Continue brings it back. */
  const relisted = (id: string, when: number) => landed.some(read => read.ok && read.start > when && read.continuing.has(id));
  const fail = (cause: string, at: string, detail: string): undefined => { if (!collected.some(seen => seen.cause === cause && seen.detail === detail)) collected.push({ cause, fixture: fixture.name, order, at, detail }); return undefined; };

  const unanswered = () => f.gates.filter(gate => !gate.answered);
  // Titles that must end up drawn: on their shelf when stopped, or listed there by any read that
  // landed after the stop (an older read's place is older, but it still says the title is there).
  const confirmed = new Set<string>();
  /** Stopped titles drawn on their shelf at the last check. */
  let drawnBefore = new Set<string>();
  const reconcileOf = (owner?: string) => owner && /^[A-Z]$/.test(owner) && fixture.stops[`s${owner}`] ? fixture.stops[`s${owner}`] : undefined;
  const lagging = (answer: unknown, only?: Stop) => listed(answer).all.some(title => [...stopped].some(([id, stop]) =>
    id === title.id && (!only || only.id === id) && Math.abs((title.watch?.positionSeconds ?? 0) - stop.place) > 15));
  /** Whether a full read's answer is adopted as the layout (the reference's own rule): a load unless superseded
   * by a newer layout, stop or confirmed change; a reconcile when it started after the
   * layout shown and any change, is current and does not lag its own title; any other after both, lagging no title. */
  const adopted = (gate: Gate, answer: unknown) => {
    if (gate.owner === 'L') return gate.step > Math.max(layout, lastStop, lastChange);
    if (gate.step <= layout || gate.step <= lastChange) return false;
    const reconcile = reconcileOf(gate.owner);
    if (reconcile) return stopped.get(reconcile.id)?.at === gate.step && lastStop === gate.step && !lagging(answer, reconcile);
    return !lagging(answer);
  };
  const land = (gate: Gate, answer: unknown) => {
    const ok = !!answer && !(answer instanceof Error);
    const full = gate.kind === 'ambient' || gate.kind === 'load';
    const titles = ok ? listed(answer) : { all: [], continuing: [], progress: [] };
    landed.push({ owner: gate.owner, kind: gate.kind, id: gate.id, start: gate.step, ok, full, ids: new Set(titles.all.map(title => title.id)), continuing: new Set(titles.continuing.map(title => title.id)) });
    for (const [id] of stopped) if (titles.progress.some(title => title.id === id)) confirmed.add(id);
    if (ok && full && adopted(gate, answer)) {
      pageApplied = false;
      layout = gate.step;
      landed.at(-1)!.adopted = true;
    }
    f.answer(gate, ok ? answer : answer ?? new Error('no answer'));
  };
  /** Answers every read nobody holds with what the server says now. */
  const drain = async (final: boolean) => {
    for (let round = 0; round < 40; round++) {
      await f.settle();
      const open = unanswered().filter(gate => final || !gate.owner);
      if (!open.length) return;
      for (const gate of open) {
        const value = final ? (gate.kind === 'ambient' || gate.kind === 'load' ? fixture.truth(context) : fixture.answer(undefined, gate.kind, context, gate.id))
          : fixture.answer(undefined, gate.kind, context, gate.id);
        land(gate, value);
      }
    }
  };
  /** The read an operation just started: the first gate asked since `before`. */
  const own = (before: number, owner: string, kinds: Kind[]) => {
    const gate = f.gates.slice(before).find(candidate => kinds.includes(candidate.kind) && !candidate.owner);
    if (gate) gate.owner = owner;
    return gate;
  };
  const release = (owner: string) => {
    const gate = f.gates.find(candidate => candidate.owner === owner && !candidate.answered);
    if (gate) land(gate, fixture.answer(owner, gate.kind, context, gate.id) ?? new Error('no answer'));
    return !!gate;
  };
  const drawnOn = (rows: { purpose: string; items: { id: string }[] }[], id: string, purpose: string) =>
    rows.filter(shelf => shelf.purpose === purpose).some(shelf => shelf.items.some(card => card.id === id));

  const publications: VelaState['home'][] = [];
  f.box.subscribe(() => publications.push(f.box.get().home));
  const check = (at: string, revisionBefore: number, state = f.box.get().home): Failure | undefined => {
    const rows = state.value?.rows ?? [];
    for (const shelf of rows) {
      const ids = shelf.items.map(card => card.id);
      if (new Set(ids).size !== ids.length) fail('a title twice on one shelf', at, `${shelf.id}: ${ids.join(', ')}`);
    }
    const continuing = rows.filter(shelf => shelf.purpose === 'continue');
    if (continuing.length > (fixture.continueShelves ?? 1)) fail('two Continue shelves', at, continuing.map(shelf => shelf.id).join(', '));
    if (continuing.some(shelf => !shelf.items.length)) fail('an empty Continue shelf drawn', at, continuing.map(shelf => `${shelf.id}[${shelf.items.length}]`).join(' '));
    if (state.progressRevision - revisionBefore > 1) fail('more than one revision for one operation', at, `${revisionBefore} -> ${state.progressRevision}`);
    for (const [id, stop] of stopped) {
      if (changedAt.has(id)) continue;
      for (const card of rows.flatMap(shelf => shelf.items).filter(card => card.id === id)) {
        if (card.progressSeconds >= stop.place) continue;
        if (!mayMoveBack(id, stop)) fail('a held place rolled back by an older read', at, `${id} at ${card.progressSeconds}, held ${stop.place}`);
      }
      // The viewer's own removal or mark, waiting or taken, takes it off without a read.
      const own = fixture.mutation?.id === id && fixture.mutation.name !== 'favourite' && (pending || taken >= 0);
      if (drawnBefore.has(id) && !own && !drawnOn(rows, id, stop.purpose) && !mayDrop(id, stop)) fail('a drawn title left its shelf with no read covering it', at, `${id}; ${stop.purpose}: ${rows.filter(shelf => shelf.purpose === stop.purpose).map(shelf => `${shelf.id}[${shelf.items.map(card => card.id).join(',')}]`).join(' ') || 'none'}`);
      if (stop.purpose === 'continue' && !changedAt.has(id) && drawnOn(rows, id, 'continue') && leftOut(id, stop)) fail('a title a newer read left out drawn again', at, `${id} on Continue`);
    }
    for (const [id, stop] of stopped) {
      const shelf = rows.find(candidate => candidate.purpose === stop.purpose && candidate.items.some(card => card.id === id));
      if (shelf) drawnShelf.set(id, shelf.id);
    }
    drawnBefore = new Set([...stopped].filter(([id, stop]) => !changedAt.has(id) && drawnOn(rows, id, stop.purpose)).map(([id]) => id));
    for (const [id, when] of changedAt) {
      const how = context.changed.get(id);
      const drawn = continuing.flatMap(shelf => shelf.items).filter(card => card.id === id);
      if (relisted(id, when)) continue;
      if (how !== 'finished' && drawn.length) fail(`a title ${how} came back`, at, `${id} on Continue at ${drawn[0]!.progressSeconds}`);
      if (how === 'finished' && drawn.some(card => card.progressSeconds > 0 && !card.played)) fail('a title finished here drawn in progress', at, `${id} at ${drawn[0]!.progressSeconds}`);
    }
    const mutation = fixture.mutation;
    // A change waiting on the server, or taken, stays drawn until a successful read that started
    // after it brings the title where the change acts (Continue for a removal or a mark).
    // A removal waiting holds until the server takes or refuses it, whatever a read lists meanwhile.
    const answered = mutation && landed.some(read => read.ok && read.start > made && (mutation.name === 'favourite' ? read.ids
      : pending ? new Set<string>() : read.continuing).has(mutation.id));
    if (mutation && (pending || taken >= 0) && !answered) {
      const cards = rows.flatMap(shelf => shelf.items).concat(state.value?.hero ?? []).filter(card => card.id === mutation.id);
      if (mutation.name === 'favourite' && cards.some(card => !card.favorite)) fail('a change waiting or taken lost from a card', at, `${mutation.id} not a favourite`);
      if (pending && mutation.name !== 'favourite' && continuing.some(shelf => shelf.items.some(card => card.id === mutation.id))) fail('a change waiting on the server undone', at, `${mutation.id} on Continue`);
    }
    return undefined;
  };

  for (let step = 0; step < order.length; step++) {
    const op = order[step]!;
    f.at.step = step;
    const before = f.gates.length;
    const revision = f.box.get().home.progressRevision;
    const stop = fixture.stops[op];
    if (stop && /^s[A-Z]$/.test(op)) {
      const owner = op[1]!;
      // A title on its shelf when stopped must stay there.
      if (drawnOn(f.box.get().home.value?.rows ?? [], stop.id, stop.purpose ?? 'continue')) confirmed.add(stop.id);
      const watched = { titleId: stop.id, positionSeconds: stop.place, finished: false, ...(stop.viewedAt ? { viewedAt: stop.viewedAt } : {}) };
      f.home.watched(watched);
      void f.home.reconcile(watched).catch(() => {});
      await f.settle();
      own(before, owner, ['ambient', 'shelf']);
      stopped.set(stop.id, { place: stop.place, at: step, reconcile: owner, purpose: stop.purpose ?? 'continue' });
      lastStop = step;
    } else if (/^r[A-Z]$/.test(op)) {
      const owner = op[1]!;
      const startedAt = f.gates.find(gate => gate.owner === owner)?.step;
      const current = lastStop === startedAt;
      release(owner);
      if (current) {
        currentReconciles++;
        // The reconcile settles its whole batch: every stop not yet settled.
        for (const value of stopped.values()) if (value.settledAt === undefined) {
          value.settledAt = step;
          value.settledBy = owner;
        }
      }
    } else if (op === 'L') {
      void f.home.load().catch(() => {});
      await f.settle();
      own(before, 'L', ['load']);
    } else if (op === 'P') {
      void f.home.moreRows().catch(() => {});
      await f.settle();
      if (own(before, 'P', ['page'])) pageLayout = layout;
    } else if (op === 'R') {
      void f.home.rowItems('continue').catch(() => {});
      await f.settle();
      own(before, 'R', ['rowpage']);
    } else if (op === 'V') {
      const shelf = f.box.get().home.value?.rows.find(candidate => candidate.purpose === 'continue');
      if (shelf) void f.home.resolveRow(shelf).catch(() => {});
      await f.settle();
      own(before, 'V', ['ambient']);
    } else if (op === 'H' && wired && fixture.mutation) {
      void wired.catalogue.setTitleWatch(fixture.mutation.id, fixture.mutation.change as never).catch(() => {});
      await f.settle();
      pending = true;
      made = step;
    } else if (op === 'Hr' && wired && fixture.mutation) {
      const { id, name, refuse } = fixture.mutation;
      pending = false;
      if (refuse) wired.answer.reject(new Error('refused'));
      else {
        context.changed.set(id, name);
        if (name !== 'favourite') changedAt.set(id, step);
        taken = step;
        lastChange = step;
        wired.answer.resolve(undefined);
      }
      await f.settle();
      // Home's own read after a confirmed change waits for `Mr` when the fixture holds it.
      if (fixture.ops.Mr) own(before, 'M', ['ambient']);
    } else if (/^[A-Z]r$/.test(op)) {
      const owner = op[0]!;
      const shown = new Map((f.box.get().home.value?.rows ?? []).map(shelf => [shelf.id, shelf]));
      const released = release(owner);
      if (released && owner === 'R') pageApplied = true;
      if (released && owner === 'P' && layout === pageLayout) pageApplied = true;
      if (released && fixture.dated?.includes(owner)) datedLanded = true;
      if (released && owner === 'P' && fixture.untouched) {
        await f.settle();
        const now = new Map((f.box.get().home.value?.rows ?? []).map(shelf => [shelf.id, shelf]));
        const moved = fixture.untouched.filter(id => shown.get(id) !== now.get(id));
        if (moved.length) fail('a row the page did not change drawn anew', `after ${op}`, moved.join(', '));
      }
    } else if (op === 'T') {
      // The clock passes every stop's lifetime. Each fixture stop has a reconcile, which settles it
      // when it answers: the clock settles only an abandoned stop, so none here.
      f.clock.now += LEDGER_MS + 1;
    } else if (op === 'O') {
      // An unrelated viewer change.
      f.home.changed('other', { played: true } as Change);
      lastChange = step;
    } else if (op === 'X' && fixture.change) {
      const { id, name } = fixture.change;
      context.changed.set(id, name);
      if (name !== 'favourite') changedAt.set(id, step);
      lastChange = step;
      if (name === 'favourite') f.home.changed(id, { favorite: true } as Change);
      else if (name === 'removed') f.home.changed(id, { continueWatching: false } as Change);
      else if (name === 'marked') f.home.changed(id, { played: true } as Change);
      else f.home.watched({ titleId: id, positionSeconds: 100, finished: true });
    }
    await drain(false);
    for (const [index, state] of publications.splice(0).entries()) check(`${op} publication ${index}`, revision, state);
    check(`after ${op}`, revision);
  }

  // Every read answers with the server's word.
  const revisionBefore = f.box.get().home.progressRevision;
  f.at.step = order.length;
  await drain(true);
  for (const [index, state] of publications.splice(0).entries()) check(`drain publication ${index}`, revisionBefore, state);
  check('after every read answered', revisionBefore);
  const state = f.box.get().home;
  const rows = state.value?.rows ?? [];
  const continuing = rows.filter(shelf => shelf.purpose === 'continue');
  const shelves = (list: typeof rows) => list.map(shelf => `${shelf.id}[${shelf.items.map(card => card.id).join(',')}]`).join(' ') || 'none';
  for (const [id, stop] of stopped) {
    if (changedAt.has(id)) continue;
    const drawn = rows.filter(shelf => shelf.purpose === stop.purpose).flatMap(shelf => shelf.items).filter(card => card.id === id);
    // A full read that started after the stop settled may drop it (the server's word wins from then).
    if (!drawn.length && confirmed.has(id) && !mayDrop(id, stop)) fail('a confirmed stop missing from Continue', 'after every read answered', `${id}; Continue: ${shelves(continuing)}`);
    if (drawn.length && !mayMoveBack(id, stop) && drawn[0]!.progressSeconds !== stop.place) fail('a confirmed stop at the wrong place', 'after every read answered', `${id} at ${drawn[0]!.progressSeconds}, expected ${stop.place}`);
  }
  for (const [id, place] of Object.entries(fixture.ends?.(order) ?? {})) {
    const drawn = continuing.flatMap(shelf => shelf.items).find(card => card.id === id);
    if (drawn?.progressSeconds !== place) fail('a place the server took not drawn', 'after every read answered', `${id} at ${drawn?.progressSeconds ?? 'none'}, expected ${place}`);
  }
  for (const [id, want] of Object.entries(fixture.copies ?? {})) {
    for (const card of rows.flatMap(shelf => shelf.items).concat(state.value?.hero ?? []).filter(card => card.id === id)) {
      const wrong = Object.entries(want).filter(([key, value]) => (card as unknown as Record<string, unknown>)[key] !== value);
      if (wrong.length) fail('a card drawn other than the newest read', 'after every read answered', `${id}: ${wrong.map(([key]) => `${key} ${String((card as unknown as Record<string, unknown>)[key])}`).join(', ')}`);
    }
  }
  for (const [id, want] of Object.entries(fixture.shelves ?? {})) {
    const got = rows.find(shelf => shelf.id === id)?.items.map(card => card.id);
    if (JSON.stringify(got) !== JSON.stringify(want)) fail("a page's shelves not drawn as sent", 'after every read answered', `${id}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}; ${shelves(continuing)}`);
  }
  if (fixture.page && pageApplied) {
    // The page's shelf, or the Continue shelf a newer layout holds instead.
    const shelf = continuing.find(candidate => fixture.page!.shelfIds.includes(candidate.id)) ?? (continuing.length === 1 ? continuing[0] : undefined);
    const ids = shelf?.items.map(card => card.id) ?? [];
    // A card not drawn is still reachable when the shelf keeps a cursor to page to it.
    const missing = shelf?.nextCursor && shelf.continuation === 'more' ? [] : fixture.page.others.filter(id => !ids.includes(id));
    if (missing.length) fail("a page's other cards lost", 'after every read answered', `missing ${missing.join(', ')}; shelf ${shelf?.id ?? 'none'} [${ids.join(',')}]`);
    if (fixture.page.cursor && shelf?.nextCursor !== fixture.page.cursor) fail("a page's cursor lost", 'after every read answered', `${shelf?.id}: '${shelf?.nextCursor ?? ''}'`);
  }
  const revisions = typeof fixture.revisions === 'function' ? fixture.revisions(order) : fixture.revisions ?? currentReconciles;
  if (state.progressRevision !== revisions) fail('revision count', 'after every read answered', `${state.progressRevision}, expected ${revisions}`);
  // A final load is the server's word.
  const loading = f.home.load();
  await drain(true);
  await loading;
  const truth = fixture.truth(context) as unknown as { rows: { purpose: string; items: { title: { id: string; watch: { positionSeconds: number } } }[] }[] };
  const want = truth.rows.filter(shelf => shelf.purpose === 'continue').flatMap(shelf => shelf.items.map(entry => [entry.title.id, entry.title.watch.positionSeconds]));
  const got = (f.box.get().home.value?.rows ?? []).filter(shelf => shelf.purpose === 'continue').flatMap(shelf => shelf.items.map(card => [card.id, card.progressSeconds]));
  if (JSON.stringify(got) !== JSON.stringify(want)) fail('Home after a final load is not the server', 'after the final load', `${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
  return collected;
}

// Keep every family in the small bound. Sample without replacement and
// always retain the refusal order that exposed the transient empty shelf.
function schedules(fixture: Fixture[]) {
  let seed = 190;
  return fixture.flatMap(item => {
    const all = orders(item.ops);
    for (let n = all.length; n > 1; n--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = seed % n;
      [all[n - 1], all[j]] = [all[j]!, all[n - 1]!];
    }
    return all.filter((order, i) => FULL || i < 24 || order.join(' ') === 'sA H sB Hr L Lr rB rA')
      .map(order => ({ fixture: item, order }));
  });
}

async function sweep(list: Fixture[]) {

  const failures: Failure[] = [];
  let count = 0;
  for (const { fixture, order } of schedules(list)) {
    count++;
    const found = await run(fixture, order);
    if (REPORT) for (const error of found) console.log(JSON.stringify(error));
    failures.push(...found);
  }
  const causes = new Map<string, Failure[]>();
  for (const failure of failures) causes.set(failure.cause, [...(causes.get(failure.cause) ?? []), failure]);
  return { count, failures, causes };
}

function report(family: string, result: Awaited<ReturnType<typeof sweep>>) {
  const lines = [`${family}: ${result.count} orders, ${result.failures.length} fail`];
  for (const [cause, list] of result.causes) {
    const fixtures = new Map<string, number>();
    for (const failure of list) fixtures.set(failure.fixture, (fixtures.get(failure.fixture) ?? 0) + 1);
    const first = list[0]!;
    lines.push(`  ${cause}: ${list.length} (${[...fixtures].map(([name, n]) => `${name}: ${n}`).join('; ')})`);
    lines.push(`    e.g. ${first.fixture}: ${first.order.join(' ')} -- ${first.at}: ${first.detail}`);
  }
  return lines.join('\n');
}

for (const { family, fixtures: list } of fixtures()) {
  const body = async () => {
    const schedule = globalThis.setTimeout;
    // Advance only the injected reconcile delays. All network answers are explicit.
    globalThis.setTimeout = ((fn: () => void, ms: number) => {
      if (ms !== 1 && ms !== 2) return schedule(fn, ms);
      queueMicrotask(fn);
    }) as typeof setTimeout;
    const result = await sweep(list).finally(() => { globalThis.setTimeout = schedule; });
    if (REPORT) console.log(report(family, result));
    expect(result.count).toBeGreaterThan(0);
    expect(result.failures.map(failure => `seed 190 | ${failure.cause} | ${failure.fixture} | ${failure.order.join(' ')} | ${failure.at} | ${failure.detail}`)).toEqual([]);
  };
  test(`Home order sweep: ${family}`, body, 60_000);
}

// An independent model for overlapping writes and reads. The server keeps its
// two cards in order and changes the cursor with each adopted answer.
async function race(seed: number, outcome: 'refuse' | 'accept' | 'timeout', recovery: 'present' | 'absent' | 'hung' | 'failed', retry: boolean) {
  const film = ['film', 42] as Place;
  const snapshot = (listed: boolean, cursor: string) => home([ordinary(),
    row('continue', 'continue', [...(listed ? [film] : []), ['other', 9]], cursor)], 'more');
  const f = harness(snapshot(true, 'initial'));
  const timers = new Map<object, { fn: () => void; ms: number }>();
  const trace: string[] = [];
  const schedule = globalThis.setTimeout;
  const clear = globalThis.clearTimeout;
  globalThis.setTimeout = ((fn: () => void, ms: number) => {
    if (ms !== 20_000 && ms !== 180_000) return schedule(fn, ms);
    const key = {};
    timers.set(key, { fn, ms });
    return key;
  }) as typeof setTimeout;
  globalThis.clearTimeout = ((key: object) => { if (!timers.delete(key)) clear(key as never); }) as typeof clearTimeout;
  const expire = (delay = 180_000) => { for (const [key, { fn, ms }] of [...timers]) if (ms === delay && timers.delete(key)) fn(); };
  try {
    await f.home.ensure();
    const tokens = new Set<number>();
    let removedAt = 0, listedBy = 1, cursor = 'initial', guard = 0;
    let publication = 0;
    const failures: string[] = [];
    const compare = () => {
      const model = f.box.get().home.value!;
      const got = [model.nextCursor, ...model.rows.map(r => [r.id, r.nextCursor, ...r.items.map(c => [c.id, c.progressSeconds])])];
      const visible = !tokens.size && !guard && listedBy > removedAt;
      const want = ['more', ['ordinary', '', ['ordinary', 0]], ['continue', cursor, ...(visible ? [film] : []), ['other', 9]]];
      publication++;
      if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${publication} ${trace.join(' ')}: ${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
    };
    const unsubscribe = f.box.subscribe(compare);
    const start = async (id: number) => {
      const wire = wiredCatalogue(f);
      trace.push('H' + id);
      tokens.add(id);
      let status = 'pending';
      void wire.catalogue.setTitleWatch('film', { continueWatching: false }).then(() => { status = 'ok'; }, () => { status = 'error'; });
      await f.settle();
      return { answer: wire.answer, status: () => status };
    };
    const first = await start(1);
    const second = retry && outcome !== 'timeout' ? await start(2) : undefined;
    const old = seed % 2 === 0;
    if (old) {
      trace.push('ambient');
      void f.home.refresh('ambient', Number.MAX_SAFE_INTEGER);
      await f.settle();
    }
    trace.push(outcome);
    tokens.delete(1);
    if (outcome === 'timeout') {
      guard = 2;
      expire(20_000);
    } else if (outcome === 'accept') {
      removedAt = 2;
      first.answer.resolve(undefined);
    } else first.answer.reject(new Error('refused'));
    await f.settle();
    expect(first.status()).toBe(outcome === 'accept' ? 'ok' : 'error');
    if (second) {
      if (outcome === 'refuse') expect(f.gates.length).toBe(Number(old));
      trace.push('refuse2');
      tokens.delete(2);
      second.answer.reject(new Error('refused'));
      await f.settle();
      expect(second.status()).toBe('error');
    }
    const newer = retry && outcome === 'timeout' ? await start(2) : undefined;
    if (outcome === 'timeout') {
      expect(f.gates.length).toBe(Number(old) + 1);
      trace.push('late');
      if (seed % 3) first.answer.resolve(undefined);
      else first.answer.reject(new Error('late'));
      await f.settle();
      expect(f.gates.length).toBe(Number(old) + 1);
    }
    const answer = async (gate: Gate, kind: typeof recovery) => {
      trace.push(kind);
      guard = 0;
      if (kind === 'hung') expire();
      else if (kind === 'failed') f.answer(gate, new Error('failed'));
      else {
        cursor = 'fresh';
        listedBy = kind === 'present' ? 3 : 0;
        f.answer(gate, snapshot(!!listedBy, cursor));
      }
      await f.settle();
    };
    expect(f.gates.length).toBeGreaterThan(0);
    await answer(f.gates.at(-1)!, outcome === 'timeout' ? recovery : outcome === 'accept' ? 'absent' : 'present');
    if (newer) {
      tokens.delete(2);
      trace.push('refuse2');
      newer.answer.reject(new Error('refused'));
      await f.settle();
      await answer(f.gates.at(-1)!, 'present');
    }
    compare();
    unsubscribe();
    expect(failures).toEqual([]);
    const final = f.home.load();
    await f.settle();
    f.answer(f.gates.at(-1)!, snapshot(true, 'last'));
    await final;
    expect(f.box.get().home.value!.rows[1]!.items.map(c => c.id)).toEqual(['film', 'other']);
  } catch (error) {
    throw new Error(`seed ${seed}: ${trace.join(' ')}`, { cause: error });
  } finally {
    globalThis.setTimeout = schedule;
    globalThis.clearTimeout = clear;
  }
}

test('first refusal cannot flash a title through a second removal', () => race(1, 'refuse', 'present', true));
test('deadline errors and requires a new bounded read before restoring, ignoring late answers', () => race(2, 'timeout', 'hung', true));
test('seeded write and recovery orders', async () => {
  let seed = 168;
  for (let i = 0; i < (FULL ? 1024 : 48); i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    await race(seed, (['refuse', 'accept', 'timeout'] as const)[seed % 3]!,
      (['hung', 'failed', 'present', 'absent'] as const)[seed >>> 30]!, !!(seed & 8));
  }
}, 60_000);

test('Home changes reach replace only through the Home boundary', async () => {
  const f = harness(home([ordinary()]));
  const owner = f.home as unknown as { drawn?: VelaState['home'] };
  const replace = f.box.replace.bind(f.box);
  f.box.replace = state => {
    if (state.home !== f.box.get().home && owner.drawn !== state.home) throw new Error('outside Home');
    replace(state);
  };
  await f.home.ensure();
  expect(() => f.box.update('home', () => initialHome)).toThrow('outside Home');
});

test('pending show and season marks cover episodes and resume actions until refusal', async () => {
  for (const id of ['show', 'season']) for (const played of [true, false]) {
    const episode = { ...title('episode', 42), kind: 'episode', showId: 'show', seasonNumber: 2, episodeNumber: 1 };
    const shelf = row('continue', 'continue', [['episode', 42], ['other', 9]]);
    Object.assign(shelf.items[0]!.title, episode);
    const data = { ...home([shelf]), heroes: [{ title: episode, reason: 'resume', action: { kind: 'resume', titleId: 'episode' }, receiptToken: '' }] } as unknown as Bootstrap;
    const f = harness(data);
    await f.home.ensure();
    const wire = wiredCatalogue(f);
    const done = wire.catalogue.setTitleWatch(id, { played }, { kind: id, showId: 'show', seasonNumber: 2 }).catch(() => 'error');
    await f.settle();
    const load = f.home.load();
    await f.settle();
    f.answer(f.gates[0]!, data);
    await load;
    const held = f.box.get().home.value!;
    wire.answer.reject(new Error('refused'));
    expect(await done).toBe('error');
    expect(held.rows[0]!.items.map(c => c.id)).toEqual(['other']);
    expect([held.hero[0]!.played, held.hero[0]!.progressSeconds, held.heroActions[0]!.action]).toEqual([played, 0, 'play']);
    expect(f.box.get().home.value!.heroActions[0]!.action).toBe('resume');
  }
});

test('first hidden library retains the token, session reset discards it', async () => {
  const data = home([row('continue', 'continue', [['film', 42], ['other', 9]])]);
  const f = harness(data);
  await f.home.ensure();
  const wire = wiredCatalogue(f);
  void wire.catalogue.setTitleWatch('film', { continueWatching: false }).catch(() => {});
  await f.settle();
  f.box.replace({ ...f.box.get(), auth: { serverId: 's', viewerId: 'v' }, libraryOrders: { '["s","v"]': { hidden: ['x'] } } } as never);
  await f.settle();
  f.answer(f.gates[0]!, data);
  await f.settle();
  const ids = () => f.box.get().home.value!.rows[0]!.items.map(c => c.id);
  expect(ids()).toEqual(['other']);
  f.reset();
  const load = f.home.load();
  await f.settle();
  f.answer(f.gates.at(-1)!, data);
  await load;
  expect(ids()).toEqual(['film', 'other']);
});

test('a partial shelf answer never withdraws the unread shelf', async () => {
  for (const missing of ['continue', 'next-up']) for (const reverse of [false, true]) {
    const first = row('continue', 'continue', [['film', 10]], 'continue-more');
    const f = harness(home([first, nextUp(12), ordinary()]));
    await f.home.ensure();
    const other = f.box.get().home.value!.rows[2];
    const stop = { titleId: 'film', positionSeconds: 42, finished: false };
    f.home.watched(stop);
    const work = f.home.reconcile(stop);
    await f.settle();
    expect(f.gates.length).toBe(2);
    const seen: unknown[] = [];
    f.box.subscribe(() => {
      const rows = f.box.get().home.value!.rows;
      seen.push([rows[2] === other, ...rows.map(r => [r.id, r.nextCursor, r.items[0]?.progressSeconds])]);
    });
    for (const gate of reverse ? [...f.gates].reverse() : f.gates) {
      f.answer(gate, gate.id === missing ? new Error('failed') : gate.id === 'next-up' ? nextUp(12)
        : row('continue', 'continue', [['film', 42]], 'continue-more'));
    }
    await f.settle();
    if (missing === 'continue') {
      expect(f.gates[2]?.kind).toBe('ambient');
      f.answer(f.gates[2]!, new Error('failed'));
    }
    await work;
    expect(f.gates.length).toBe(missing === 'continue' ? 3 : 2);
    for (const state of seen) expect(state).toEqual([true, ['continue', 'continue-more', 42], ['next-up', '', 12], ['ordinary', '', 0]]);
    expect(f.box.get().home.value!.rows[0]!.items[0]!.progressSeconds).toBe(42);
  }
});

test('an expired row page cannot append or release a retry on the same cursor', async () => {
  const schedule = globalThis.setTimeout;
  try {
    for (const failed of [true, false]) {
      const f = harness(home([row('continue', 'continue', [['film', 42]], 'same'), ordinary()]));
      await f.home.ensure();
      let expire: (() => void) | undefined;
      globalThis.setTimeout = ((fn: () => void, ms: number) => {
        if (ms === 180_000) expire = fn;
        return schedule(fn, ms);
      }) as typeof setTimeout;
      const old = f.home.rowItems('continue');
      await f.settle();
      expect(expire).toBeDefined();
      expire!();
      await old;
      const retry = f.home.rowItems('continue');
      await f.settle();
      f.answer(f.gates[0]!, failed ? new Error('late') : row('continue', 'continue', [['late', 20]]));
      await f.settle();
      expect(f.box.get().home.rowsLoading).toEqual(['continue']);
      f.answer(f.gates[1]!, row('continue', 'continue', [['fresh', 9]], 'next'));
      await retry;
      const shelf = f.box.get().home.value!.rows[0]!;
      expect([shelf.nextCursor, ...shelf.items.map(c => c.id)]).toEqual(['next', 'film', 'fresh']);
    }
  } finally {
    globalThis.setTimeout = schedule;
  }
});

test('both page levels preserve row order, card positions and cursor ownership at every publication', async () => {
  for (const order of orders({ P: [], R: [], Pr: ['P'], Rr: ['R'] })) {
    const f = harness(home([ordinary(), row('continue', 'continue', [['film', 42]], 'items')], 'rows'));
    await f.home.ensure();
    const untouched = f.box.get().home.value!.rows[0];
    const diffs: string[] = [];
    let page = false, items = false, at = 0;
    const compare = () => {
      const value = f.box.get().home.value!;
      const got = [value.rows[0] === untouched, value.nextCursor, ...value.rows.map(r =>
        [r.id, r.nextCursor, ...r.items.map(c => [c.id, c.progressSeconds])])];
      const want = [true, page ? 'more' : 'rows', ['ordinary', '', ['ordinary', 0]],
        ['continue', items ? 'next' : 'items', ['film', 42], ...(items ? [['other', 9]] : [])],
        ...(page ? [['latest', '', ['latest', 0]]] : [])];
      if (JSON.stringify(got) !== JSON.stringify(want)) diffs.push(`${order.join(' ')} publication ${at}: ${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
      at++;
    };
    f.box.subscribe(compare);
    for (const step of order) {
      if (step === 'P') void f.home.moreRows();
      if (step === 'R') void f.home.rowItems('continue');
      if (step === 'Pr') {
        page = true;
        f.answer(f.gates.find(g => g.kind === 'page')!, { items: [latest()], continuation: 'more', nextCursor: 'more' });
      }
      if (step === 'Rr') {
        items = true;
        f.answer(f.gates.find(g => g.kind === 'rowpage')!, row('continue', 'continue', [['other', 9]], 'next'));
      }
      await f.settle();
      compare();
    }
    expect(diffs).toEqual([]);
  }
});
