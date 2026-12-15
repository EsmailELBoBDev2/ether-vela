import { HOME_SLOW_MS, Home, initialHome } from '../src/store/home';
import { StateBox, idle } from '../src/store/state';
import type { VelaState } from '../src/store';
import { Session } from '../src/store/session';
import { Catalogue } from '../src/store/catalogue';
import type { Bootstrap } from '../src/wire';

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
  guardHome(box, store);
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
  return { box, session, reset() { (session as { epoch: number }).epoch++; reset(); }, home: store, gates, settle, answer, clock, at };
}

/** The catalogue wired to Home as the store wires it, over a server whose answer to the viewer's
 * change waits until released: confirmed changes reach Home, and Home reads again after one. */
function wiredCatalogue(f: ReturnType<typeof harness>, refresh = true) {
  const state = f.box.get() as unknown as Record<string, unknown>;
  f.box.replace({ ...state, titles: {}, related: {}, rows: {}, library: {}, collections: {},
    search: { query: '', generation: 0, fast: { status: 'idle', items: [], error: '', liveChannels: [], liveProgrammes: [] },
      descriptive: { status: 'idle', items: [], error: '', canRetry: false }, ai: { status: 'idle', items: [], error: '' } } } as never);
  const answer = resolvers();
  const adapter = { titleActions: async () => ({ notInterested: true, thumbsUp: true }), setTitleWatch: () => answer.promise };
  const session = { get epoch() { return f.session.epoch; }, onReset() {}, key: () => 'k', check() {}, async ready() { return { adapter }; } } as unknown as Session;
  const catalogue = new Catalogue(f.box, session, () => 640, {}, (id, change) => {
    if (id && change) f.home.changed(id, change);
    if (refresh) void f.home.refresh('mutation');
  }, false, undefined, f.home);
  return { catalogue, answer };
}

export { title, row, home, latest, ordinary, nextUp, stale, harness, wiredCatalogue, type Gate, type Kind, type Place };

export function guardHome(box: StateBox<VelaState>, home: Home) {
  const replace = box.replace.bind(box);
  box.replace = state => {
    if (state.home !== box.get().home && state.home !== (home as unknown as { drawn?: VelaState['home'] }).drawn) {
      throw new Error('Home written outside Home.commit');
    }
    replace(state);
  };
}

// ---------- orders ----------
export function orders(ops: Record<string, string[]>): string[][] {
  const names = Object.keys(ops);
  const out: string[][] = [];
  const walk = (done: string[]) => {
    if (done.length === names.length) { out.push(done); return; }
    for (const name of names) if (!done.includes(name) && ops[name]!.every(need => done.includes(need))) walk([...done, name]);
  };
  walk([]);
  return out;
}
