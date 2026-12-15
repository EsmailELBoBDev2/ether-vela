import { expect, test } from 'bun:test';
import { orders, harness, home, ordinary, row, title, wiredCatalogue, type Place } from './home-harness';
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
  const write = async (id = 'film', change: Change = remove, start?: () => void) => {
    const w = wiredCatalogue(f, false);
    start?.();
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
const cases = new Set<string>();
export let generatedOrders = 0, recoveryOrders = 0;
function order(name: string, run: (f: Run) => Promise<void>, first = snapshot(), kind: 'named' | 'generated' | 'structural' = 'named') {
  if (cases.has(name)) throw new Error('duplicate schedule ' + name);
  cases.add(name);
  if (kind === 'generated') generatedOrders++;
  if (kind === 'named') recoveryOrders++;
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

// Keep the same cursor live when recovery wins, so a late page really appends.
for (const page of ['Home', 'row']) {
  const first = page === 'Home' ? home([ordinary()], 'p') : home([shelf([other], 'p')]);
  for (const steps of orders({ page: [], append: ['page'], recover: ['page'] })) {
    order(['deadline', page, ...steps].join(' '), async f => {
      const places = () => f.rows().flatMap(r => r.items.map(c => [c.id, c.progressSeconds]));
      let supplied = page === 'row';
      const unsubscribe = f.box.subscribe(() => {
        const cards = places();
        if (cards.length) supplied = true;
        if (supplied && (cards.length !== 1 || cards[0]?.[0] !== 'other' || cards[0]?.[1] !== 9)) {
          f.errors.push('expected only Other at 9, saw ' + JSON.stringify(cards));
        }
      });
      const write = await f.write();
      await f.tick(20_000);
      expect(await write.done).toBe('failed');
      expect(f.gates.map(g => g.kind)).toEqual(['ambient']);
      for (const step of steps) {
        if (step === 'page') {
          if (page === 'Home') void f.home.moreRows();
          else void f.home.rowItems('continue');
          await f.settle();
          expect(f.gates[1]?.kind).toBe(page === 'Home' ? 'page' : 'rowpage');
        } else if (step === 'append') {
          await f.land(1, page === 'Home'
            ? { items: [{ ...shelf(), key: 'k' }], continuation: 'more', nextCursor: 'next' }
            : shelf(undefined, 'next'));
          expect(page === 'Home' ? f.box.get().home.value!.nextCursor : f.rows()[0]?.nextCursor).toBe('next');
        } else {
          const fresh = page === 'Home' ? home([ordinary(), { ...shelf([other]), id: 'fresh', key: 'k' }], 'p')
            : home([shelf([other], 'p')]);
          await f.land(0, steps[1] === 'append' ? snapshot(false) : fresh);
        }
        if (step !== 'page') expect(places()).toEqual([other]);
      }
      unsubscribe();
      // The same title is eligible again on a page requested after the reply.
      if (steps[1] === 'recover') {
        if (page === 'Home') void f.home.moreRows();
        else void f.home.rowItems('continue');
        await f.settle();
        await f.land(2, page === 'Home'
          ? { items: [{ ...shelf([film]), id: 'later', key: 'k' }], continuation: 'exhausted' }
          : shelf([film]));
        expect(places()).toEqual([other, film]);
      }
    }, first, 'generated');
  }
}

order('a row read-on started after recovery can list a rewatched film', async f => {
  const write = await f.write();
  f.hidden.add('film');
  await f.tick(20_000);
  expect(await write.done).toBe('failed');
  const paging = f.home.rowItems('continue');
  await f.settle();
  expect(f.gates.map(g => g.kind)).toEqual(['ambient', 'rowpage']);
  await f.land(0, home([shelf([other], 'p')]));
  expect(f.ids()).toEqual(['other']);

  // Film is watched elsewhere. The duplicate on P makes Home request Q.
  await f.land(1, shelf([other], 'q'));
  expect(f.rows()[0]?.nextCursor).toBe('q');
  expect(f.gates[2]?.kind).toBe('rowpage');
  f.hidden.delete('film');
  await f.land(2, shelf([['film', 67]]));
  await paging;
  expect(f.rows()[0]?.items.map(c => [c.id, c.progressSeconds])).toEqual([other, ['film', 67]]);
}, home([shelf([film, other], 'p')]));

order('a load started during recovery can list the title after the omission', async f => {
  await f.write();
  await f.tick();
  void f.home.load();
  await f.settle();
  await f.land(0, snapshot(false));
  expect(f.ids()).toEqual(['other']);
  await f.land(1, snapshot());
  expect(f.ids()).toEqual(['film', 'other']);
});

for (const pageFirst of [true, false]) {
  order('a newer shelf listing survives recovery with the page answering ' + (pageFirst ? 'first' : 'last'), async f => {
    await f.write();
    await f.tick();
    void f.home.reconcile({ titleId: 'other', positionSeconds: 9, finished: false });
    await f.settle();
    void f.home.moreRows();
    await f.settle();
    expect(f.gates.map(g => g.kind)).toEqual(['ambient', 'shelf', 'page']);
    const listing = { ...shelf([other, film]), key: 'k' };
    const append = () => f.land(2, { items: [{ ...listing, id: 'more' }], continuation: 'exhausted' });
    if (pageFirst) await append();
    await f.land(1, listing);
    if (!pageFirst) await append();
    expect(f.ids()).toEqual(['other']);
    await f.land(0, snapshot(false));
    expect(f.ids()).toEqual(['other', 'film']);
  }, home([{ ...shelf([other]), key: 'k' }], 'p'));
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

for (const after of ['expiry', 'late acceptance', 'throw', 'reset', 'new hold']) {
  order(`remove deadline, ${after}`, async f => {
    const w = await f.write();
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
    const before = f.box.get().home;
    w.answer.resolve(undefined);
    await f.settle();
    expect(f.gates.length).toBe(1);
    expect(f.box.get().home).toBe(before);
    if (after === 'reset' || after === 'new hold') expect(f.ids()).not.toContain('film');
    else expect(f.ids()).toEqual(['film', 'other']);
  });
}

order('members keep shelf metadata without sibling cards', async f => {
  const { members } = (f.home as unknown as { membership: { members: Map<string, { shelf: object }> } }).membership;
  expect(members.size).toBe(2);
  for (const member of members.values()) expect('items' in member.shelf).toBe(false);
}, snapshot(), 'structural');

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
}, snapshot(), 'structural');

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

order('notInterested rollback survives removal of a different title', async f => {
  const feedback = await f.write('other', { notInterested: true });
  const removal = await f.write();
  removal.answer.resolve(undefined);
  expect(await removal.done).toBe('accepted');
  f.hidden.add('film');
  feedback.answer.reject(new Error('refused'));
  await f.settle();
  expect(f.ids()).toEqual(['other']);
});

// Generate every linear extension of each dependency graph. The model follows
// events before publication. No production matching or timing logic is shared.
type Write = Awaited<ReturnType<Run['write']>>;
for (const feedbackId of ['film', 'other']) {
  for (const page of ['Home', 'row']) {
    const first = page === 'Home' ? home([shelf()], 'p') : home([shelf(undefined, 'p')]);
    const fresh = page === 'Home' ? home([shelf([other])], 'p') : home([shelf([other], 'p')]);
    const steps = orders({ page: [], remove: ['page'], feedback: ['page'], deadline: ['remove', 'feedback'],
      stop: ['remove', 'feedback'], recover: ['deadline'], refuse: ['deadline'], append: ['deadline'] });
    for (const stepsInOrder of steps) {
      order(['removal', feedbackId, page, ...stepsInOrder].join(' '), async f => {
        let feedback: Write, removed = false, stopped = false, refused = false;
        const check = () => {
          if (removed && f.ids().includes('film')) f.errors.push('lost removal');
          const card = f.rows().flatMap(r => r.items).find(c => c.id === 'other');
          if (refused && !card) f.errors.push('missing other after refusal');
          if (stopped && card && card.progressSeconds !== 60) f.errors.push('lost stop');
        };
        f.box.subscribe(check);
        for (const step of stepsInOrder) {
          if (step === 'page') {
            if (page === 'Home') void f.home.moreRows();
            else void f.home.rowItems('continue');
          }
          if (step === 'remove') await f.write('film', remove, () => { removed = true; });
          if (step === 'feedback') feedback = await f.write(feedbackId, { notInterested: true });
          if (step === 'deadline') await f.tick();
          if (step === 'stop') {
            stopped = true;
            f.home.watched({ ...stop(), titleId: 'other' });
          }
          if (step === 'recover') await f.land(1, fresh);
          if (step === 'refuse') {
            refused = true;
            feedback!.answer.reject(new Error('refused'));
          }
          if (step === 'append') {
            const next = shelf([film]);
            await f.land(0, page === 'Home' ? { items: [{ ...next, id: 'more' }], continuation: 'exhausted' } : next);
          }
          await f.settle();
          check();
        }
      }, first, 'generated');
    }
  }
}

for (const accept of [false, true]) {
  const steps = orders({ load: [], recovery: [], newer: ['load'], settle: ['newer'], answer: ['newer'], stop: ['newer'] });
  for (const sequence of steps) {
    order(['cover', accept ? 'accept' : 'refuse', ...sequence].join(' '), async f => {
      await f.write();
      await f.tick();
      let next: Write, stopped = false, pending = false;
      let recovering = true, listed = true;
      const check = () => {
        const film = f.rows().flatMap(r => r.items).find(c => c.id === 'film');
        const visible = !recovering && !pending && listed;
        if (!!film !== visible) f.errors.push(visible ? 'missing film' : 'unexpected film');
        if (stopped && film && film.progressSeconds !== 60) f.errors.push('lost newer stop');
      };
      f.box.subscribe(check);
      for (const step of sequence) {
        if (step === 'load') void f.home.load();
        if (step === 'recovery' || step === 'answer') {
          recovering = false;
          await f.land(step === 'answer' ? 1 : 0, snapshot());
        }
        if (step === 'newer') next = await f.write('film', remove, () => { pending = true; });
        if (step === 'settle') {
          pending = false;
          if (accept) listed = false;
          if (accept) next!.answer.resolve(undefined);
          else next!.answer.reject(new Error('refused'));
        }
        if (step === 'stop') {
          stopped = true;
          f.home.watched(stop());
        }
        await f.settle();
        check();
      }
    }, snapshot(), 'generated');
  }
}

for (const scope of ['show', 'season']) for (const played of [true, false]) for (const accepted of [true, false]) {
  const episode = (position: number) => {
    const progress = shelf([['film', position], other], 'more');
    Object.assign(progress.items[0]!.title, { kind: 'episode', showId: 'show', seasonNumber: 2, episodeNumber: 1 });
    return {
      ...home([progress]),
      heroes: [{ title: { ...title('show', 0), kind: 'show' }, reason: 'resume',
        action: { kind: 'resume', titleId: 'film' }, receiptToken: '' }],
    } as unknown as Bootstrap;
  };
  order(`pending ${scope} mark played=${played}, ${accepted ? 'accepted' : 'refused'} after newer Home`, async f => {
    const action = () => f.box.get().home.value!.heroActions[0]!;
    expect(action().action).toBe('resume');
    const page = f.home.rowItems('continue');
    await f.settle();
    const mark = await f.write(scope, { played }, () => f.hidden.add('film'));
    const publications: unknown[] = [];
    const unsubscribe = f.box.subscribe(() => {
      publications.push([f.ids(), action().action, action().progress]);
    });
    const loading = f.home.load();
    await f.settle();
    await f.land(1, episode(67));
    await loading;
    await f.land(0, episode(42).rows[0]);
    await page;
    unsubscribe();
    expect(publications.length).toBeGreaterThan(0);
    expect(publications).toEqual(publications.map(() => [['other'], 'play', 0]));
    expect(f.ids()).toEqual(['other']);
    if (accepted) {
      mark.answer.resolve(undefined);
      expect(await mark.done).toBe('accepted');
      expect(f.ids()).toEqual(['other']);
      expect(action().action).toBe('play');
    } else {
      f.hidden.delete('film');
      mark.answer.reject(new Error('refused'));
      expect(await mark.done).toBe('failed');
      expect(f.rows()[0]?.items.map(c => [c.id, c.progressSeconds])).toEqual([['film', 67], other]);
      expect(action().action).toBe('resume');
    }
  }, episode(42));
}

for (const page of ['Home', 'row']) {
  const recommendation = row('all', 'recommendation', [other], 'more');
  const first = page === 'Home' ? home([ordinary()], 'more') : home([recommendation]);
  order(`accepted Not Interested excludes an older ${page} page`, async f => {
    const paging = page === 'Home' ? f.home.moreRows() : f.home.rowItems('all');
    await f.settle();
    const feedback = await f.write('film', { notInterested: true });
    feedback.answer.resolve(undefined);
    expect(await feedback.done).toBe('accepted');
    const publications: string[][] = [];
    const unsubscribe = f.box.subscribe(() => publications.push(f.box.get().home.value!.rows.flatMap(r => r.items.map(c => c.id))));
    const result = row('all', 'recommendation', [film, ['third', 3]]);
    await f.land(0, page === 'Home' ? { items: [result], continuation: 'exhausted' } : result);
    await paging;
    unsubscribe();
    expect(publications.length).toBeGreaterThan(0);
    for (const ids of publications) expect(ids).not.toContain('film');
    expect(f.box.get().home.value!.rows.flatMap(r => r.items.map(c => c.id))).toContain('third');
  }, first);
}
