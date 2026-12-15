import { expect, test } from 'bun:test';
import { harness, home, ordinary, row, wiredCatalogue, type Place } from './home-harness';
import type { Bootstrap } from '../src/wire';
import type { Change } from '../src/store/watch-state';
import type { Membership } from '../src/store/home-membership';

const film: Place = ['film', 42], other: Place = ['other', 9];
const shelf = (places: Place[] = [film, other], cursor?: string) => row('continue', 'continue', places, cursor);
const snapshot = (listed = true) => home([shelf(listed ? [film, other] : [other])]);
const remove = { continueWatching: false } as const;
const stop = (finished = false) => ({ titleId: 'film', positionSeconds: finished ? 100 : 60, finished });

// Advance a specific outstanding request, even when several have the same budget.
async function setup(first: Bootstrap, timers: Map<object, { ms: number; fn(): void }>) {
  const f = harness(first);
  await f.home.ensure();
  const rows = () => f.box.get().home.value?.rows.filter(r => r.purpose === 'continue') ?? [];
  const ids = () => rows().flatMap(r => r.items.map(c => c.id));
  const errors: string[] = [];
  const hidden = new Set<string>();
  f.box.subscribe(() => {
    const keys = new Set<string>();
    for (const r of rows()) {
      if (r.key && keys.has(r.key)) errors.push('duplicate key ' + r.key);
      if (r.key) keys.add(r.key);
      const seen = new Set<string>();
      for (const c of r.items) {
        if (seen.has(c.id) || hidden.has(c.id)) errors.push('unexpected ' + c.id);
        seen.add(c.id);
      }
    }
  });
  const write = async (id = 'film', change: Change = remove) => {
    const w = wiredCatalogue(f, false);
    const done = w.catalogue.setTitleWatch(id, change, { kind: id, showId: 'show', seasonNumber: 2 })
      .then(() => 'accepted', () => 'failed');
    await f.settle();
    return { done, answer: w.answer };
  };
  const tick = async (ms = 20_000) => {
    const timer = [...timers].find(([, t]) => t.ms === ms);
    if (!timer) throw new Error('missing deadline ' + ms);
    timers.delete(timer[0]);
    timer[1].fn();
    await f.settle();
  };
  const land = async (index: number, data: unknown) => {
    f.answer(f.gates[index]!, data);
    await f.settle();
  };
  const tickIfPending = async () => { for (const t of [...timers.values()]) await tick(t.ms); };
  return { ...f, write, tick, tickIfPending, land, rows, ids, errors, hidden };
}

type Run = Awaited<ReturnType<typeof setup>>;
const orders = new Set<string>();
function order(name: string, run: (f: Run) => Promise<void>, first = snapshot()) {
  if (orders.has(name)) throw new Error('duplicate schedule ' + name);
  orders.add(name);
  test('Home membership order: ' + name, async () => {
    const schedule = globalThis.setTimeout, clear = globalThis.clearTimeout;
    const timers = new Map<object, { ms: number; fn(): void }>();
    globalThis.setTimeout = ((fn: () => void, ms: number) => {
      const key = {};
      timers.set(key, { ms, fn });
      return key;
    }) as typeof setTimeout;
    globalThis.clearTimeout = ((key: object) => { if (!timers.delete(key)) clear(key as never); }) as typeof clearTimeout;
    try {
      const f = await setup(first, timers);
      await run(f);
      expect(f.errors).toEqual([]);
    } finally {
      globalThis.setTimeout = schedule;
      globalThis.clearTimeout = clear;
    }
  });
}

for (const read of ['load', 'refresh', 'reconcile', 'See All']) for (const listed of [false, true]) {
  for (const stale of ['omits', 'lists', 'fails', 'expires']) {
    order(`deadline, ${read} ${listed ? 'lists' : 'omits'}, recovery ${stale}`, async f => {
      const w = await f.write();
      f.hidden.add('film');
      await f.tick();
      expect(await w.done).toBe('failed');
      if (read === 'load') void f.home.load();
      if (read === 'refresh') void f.home.refresh('mutation');
      if (read === 'reconcile') void f.home.refreshProgress();
      if (read === 'See All') void f.home.resolveRow(f.rows()[0]!);
      await f.settle();
      if (listed) f.hidden.delete('film');
      await f.land(1, snapshot(listed));
      const expected = listed ? ['film', 'other'] : ['other'];
      expect(f.ids()).toEqual(expected);
      if (stale === 'expires') await f.tickIfPending();
      else await f.land(0, stale === 'fails' ? new Error('failed') : snapshot(stale === 'lists'));
      expect(f.ids()).toEqual(expected);
    });
  }
}

for (const first of [0, 1]) order('two deadlines, recovery ' + first + ' answers first', async f => {
  await f.write();
  await f.write('other');
  await f.tick();
  await f.tick();
  f.hidden.add('film');
  await f.land(first, first ? snapshot(false) : home([ordinary()]));
  expect(f.ids()).toEqual(first ? ['other'] : []);
  await f.land(1 - first, snapshot(false));
  expect(f.ids()).toEqual(['other']);
});

for (const id of ['show', 'season']) {
  const data = shelf();
  Object.assign(data.items[0]!.title, { kind: 'episode', showId: 'show', seasonNumber: 2 });
  order(id + ' hold, episode removal refused', async f => {
    const mark = await f.write(id, { played: true });
    const removal = await f.write();
    removal.answer.reject(new Error('refused'));
    await f.settle();
    expect(f.ids()).toEqual(['other']);
    expect(f.gates.length).toBe(0);
    mark.answer.reject(new Error('refused'));
    await f.settle();
    expect(f.ids()).toEqual(['film', 'other']);
  }, home([data]));
}

for (const change of [{ notInterested: true }, { played: true }, { thumbsUp: true }]) for (const retire of [true, false]) {
  order(`${Object.keys(change)[0]}, removal accepted, ${retire ? 'unrelated stop, ' : ''}rollback`, async f => {
    const old = await f.write('film', change);
    const newer = await f.write();
    newer.answer.resolve(undefined);
    expect(await newer.done).toBe('accepted');
    f.hidden.add('film');
    if (retire) f.home.watched({ ...stop(), titleId: 'elsewhere' });
    old.answer.reject(new Error('refused'));
    await f.settle();
    expect(f.ids()).toEqual(['other']);
  });
}

for (const page of ['Home', 'row']) for (const finished of [true, false]) for (const deadline of [false, true]) {
  const first = page === 'Home' ? home([ordinary()], 'p') : home([shelf([other], 'p')]);
  order(`${page} page, ${deadline ? 'deadline, recovery omits' : 'removal'}, ${finished ? 'finish' : 'stop'}, old listing`, async f => {
    if (page === 'Home') void f.home.moreRows();
    else void f.home.rowItems('continue');
    await f.settle();
    if (deadline) {
      await f.write();
      await f.tick();
      await f.land(1, first);
    } else f.home.changed('film', remove);
    f.hidden.add('film');
    f.home.watched(stop(finished));
    await f.land(0, page === 'Home' ? { items: [shelf()], continuation: 'exhausted' } : shelf([film]));
    expect(f.ids()).toEqual(['other']);
    f.hidden.clear();
    void f.home.load();
    await f.settle();
    await f.land(1 + Number(deadline), snapshot());
    expect(f.ids()).toContain('film');
  }, first);
}

for (const remint of [true, false]) order(`See All subset${remint ? ' with new id' : ''}, held tail, load, refusal`, async f => {
  void f.home.resolveRow(f.rows()[0]!);
  await f.settle();
  await f.land(0, home([{ ...shelf([film], 'cursor'), id: remint ? 'new' : 'continue' }]));
  expect(f.ids()).toEqual(['film', 'other']);
  const w = await f.write('other');
  void f.home.load();
  await f.settle();
  await f.land(1, home([ordinary()]));
  w.answer.reject(new Error('refused'));
  await f.settle();
  expect(f.ids()).toEqual(['other']);
  expect(f.rows()[0]?.id).toBe(remint ? 'new' : 'continue');
});

for (const multiple of [true, false]) order(`keyed page remints id with ${multiple ? 'two shelves' : 'one shelf'}`, async f => {
  void f.home.moreRows();
  await f.settle();
  const next = { ...shelf([['third', 3]], 'new-cursor'), id: 'new', key: 'k' };
  await f.land(0, { items: [next], continuation: 'exhausted' });
  expect(f.rows().map(r => [r.id, r.nextCursor, ...r.items.map(c => c.id)])).toEqual([
    ['new', 'new-cursor', 'film', 'other', 'third'], ...(multiple ? [['second', 'second-cursor', 'fourth']] : []),
  ]);
}, home([{ ...shelf(undefined, 'old'), key: 'k' }, ...(multiple ? [
  { ...row('second', 'continue', [['fourth', 4]], 'second-cursor'), key: 'second' },
] : [])], 'p'));

for (const action of ['played', 'remove']) {
  for (const after of ['expiry', 'late acceptance', 'throw', 'reset', 'new hold']) {
    order(`${action} deadline, ${after}`, async f => {
      const w = await f.write('film', action === 'played' ? { played: true } : remove);
      const unsub = f.box.subscribe(() => { if (after === 'throw') throw new Error('subscriber'); });
      await f.tick();
      unsub();
      expect(await w.done).toBe('failed');
      expect(f.gates.length).toBe(1);
      if (after === 'expiry') {
        await f.tick();
        expect(f.ids()).toEqual(['film', 'other']);
        await f.land(0, snapshot(false));
        expect(f.ids()).toEqual(['film', 'other']);
        return;
      }
      if (after === 'reset') f.reset();
      await f.land(0, snapshot());
      if (after === 'new hold') await f.write();
      w.answer.resolve(undefined);
      await f.settle();
      if (after === 'reset' || after === 'new hold') {
        expect(f.gates.length).toBe(1);
        expect(f.ids()).not.toContain('film');
      } else {
        expect(f.gates.length).toBe(2);
        await f.land(1, snapshot(false));
        expect(f.ids()).toEqual(['other']);
      }
    });
  }
}

order('members keep shelf metadata without sibling cards', async f => {
  const { members } = (f.home as unknown as { membership: { members: Map<string, { shelf: object }> } }).membership;
  expect(members.size).toBe(2);
  for (const member of members.values()) expect('items' in member.shelf).toBe(false);
});

order('lagging reconcile draws once', async f => {
  const { membership } = f.home as unknown as { membership: Membership };
  let draws = 0;
  const draw = membership.draw.bind(membership);
  membership.draw = (...args) => { draws++; return draw(...args); };
  const watched = stop();
  f.home.watched(watched);
  void f.home.reconcile(watched);
  await f.settle();
  for (let attempt = 0; attempt < 3; attempt++) {
    draws = 0;
    await f.land(attempt, shelf([['film', 5], other]));
    if (attempt < 2) await f.tick(attempt + 1);
  }
  expect(draws).toBe(1);
});

for (const id of ['show', 'season']) order(id + ' hold before episode appears, removal refused', async f => {
  const mark = await f.write(id, { played: true });
  void f.home.load();
  await f.settle();
  const data = shelf();
  Object.assign(data.items[0]!.title, { kind: 'episode', showId: 'show', seasonNumber: 2 });
  await f.land(0, home([data]));
  const w = await f.write();
  w.answer.reject(new Error('refused'));
  await f.settle();
  expect(f.gates.length).toBe(1);
  mark.answer.reject(new Error('refused'));
  await f.settle();
  expect(f.ids()).toEqual(['film', 'other']);
}, snapshot(false));

for (const started of ['before', 'after']) order('load starts ' + started + ' deadline, overtaken by stop', async f => {
  await f.write();
  f.hidden.add('film');
  if (started === 'before') void f.home.load();
  await f.tick();
  if (started === 'after') void f.home.load();
  f.home.watched({ ...stop(), titleId: 'elsewhere' });
  await f.settle();
  await f.land(started === 'before' ? 0 : 1, snapshot(false));
  expect(f.ids()).toEqual(['other']);
  if (started === 'before') f.hidden.clear();
  await f.land(started === 'before' ? 1 : 0, snapshot());
  expect(f.ids()).toEqual(started === 'before' ? ['film', 'other'] : ['other']);
});

export const recoveryOrders = orders.size;
