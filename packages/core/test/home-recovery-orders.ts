import { expect, test } from 'bun:test';
import { orders, harness, home, ordinary, row, wiredCatalogue, type Place } from './home-harness';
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

const episodeShelf = (cursor?: string) => {
  const data = shelf(undefined, cursor);
  Object.assign(data.items[0]!.title, { kind: 'episode', showId: 'show', seasonNumber: 2, episodeNumber: 1 });
  return data;
};
const episodeHome = (cursor?: string) => {
  const data = episodeShelf(cursor);
  return { ...home([data]), heroes: [{ title: data.items[0]!.title, reason: 'resume',
    action: { kind: 'resume', titleId: 'film' }, receiptToken: '' }] } as unknown as Bootstrap;
};

for (const newer of ['refusal', 'unsettled stop']) order('late acceptance cannot undo newer ' + newer, async f => {
  const old = await f.write();
  await f.tick();
  await f.land(0, snapshot());
  if (newer === 'unsettled stop') f.home.watched(stop());
  old.answer.resolve(undefined);
  await f.settle();
  expect(f.gates.length).toBe(2);
  if (newer === 'refusal') {
    const next = await f.write('film', { played: true });
    next.answer.reject(new Error('refused'));
    await f.settle();
  }
  expect(f.ids()).toContain('film');
  await f.land(1, snapshot(false));
  expect(f.rows()[0]?.items.find(c => c.id === 'film')?.progressSeconds).toBe(newer === 'refusal' ? 42 : 60);
});

for (const scope of ['show', 'season']) {
  order(scope + ' recovery excludes unseen episode on old page', async f => {
    void f.home.moreRows();
    await f.settle();
    await f.write(scope, { played: true });
    await f.tick();
    f.hidden.add('film');
    await f.land(1, home([ordinary()], 'p'));
    await f.land(0, { items: [episodeShelf()], continuation: 'exhausted' });
    expect(f.ids()).toEqual(['other']);
    f.hidden.clear();
    void f.home.load();
    await f.settle();
    await f.land(2, home([episodeShelf()]));
    expect(f.ids()).toEqual(['film', 'other']);
  }, home([ordinary()], 'p'));

  order('notInterested rollback respects accepted ' + scope + ' mark', async f => {
    const feedback = await f.write('film', { notInterested: true });
    f.hidden.add('film');
    const mark = await f.write(scope, { played: true });
    mark.answer.resolve(undefined);
    expect(await mark.done).toBe('accepted');
    f.home.watched({ ...stop(), titleId: 'elsewhere' });
    feedback.answer.reject(new Error('refused'));
    await f.settle();
    expect(f.ids()).toEqual(['other']);
  }, home([episodeShelf()]));

  order('overtaken load covering ' + scope + ' mark keeps played hero', async f => {
    await f.write(scope, { played: true });
    await f.tick();
    void f.home.load();
    await f.settle();
    f.home.watched({ ...stop(), titleId: 'elsewhere' });
    await f.land(1, snapshot(false));
    const value = f.box.get().home.value!;
    expect([value.hero[0]?.played, value.hero[0]?.progressSeconds, value.heroActions[0]?.action]).toEqual([true, 0, 'play']);
    expect(f.ids()).toEqual(['other']);
  }, episodeHome());
}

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
for (const scope of ['show', 'season']) for (const feedbackId of ['film', 'other']) {
  for (const page of ['Home', 'row']) {
    const first = page === 'Home' ? { ...episodeHome(), nextCursor: 'p' } : episodeHome('p');
    const fresh = page === 'Home' ? home([shelf([other])], 'p') : home([shelf([other], 'p')]);
    const steps = orders({ page: [], mark: ['page'], feedback: ['page'], deadline: ['mark', 'feedback'],
      stop: ['mark', 'feedback'], recover: ['deadline'], refuse: ['deadline'], append: ['deadline'] });
    for (const stepsInOrder of steps) {
      order([scope, feedbackId, page, ...stepsInOrder].join(' '), async f => {
        let feedback: Write, marked = false, stopped = false, refused = false;
        const check = () => {
          const model = f.box.get().home.value!;
          if (marked && (!model.hero[0]?.played || model.heroActions[0]?.action !== 'play' ||
            f.ids().some(id => id === 'film' || id === 'episode'))) f.errors.push('lost mark');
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
          if (step === 'mark') {
            await f.write(scope, { played: true }, () => { marked = true; });
          }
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
            const next = shelf([['episode', 18]]);
            Object.assign(next.items[0]!.title, { kind: 'episode', showId: 'show', seasonNumber: 2 });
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
  const steps = orders({ late: [], recovery: [], newer: ['late'], settle: ['newer'], answer: ['newer'], stop: ['newer'] });
  for (const sequence of steps) {
    order(['late', accept ? 'accept' : 'refuse', ...sequence].join(' '), async f => {
      const old = await f.write();
      await f.tick();
      let next: Write, settled = false, stopped = false, pending = false;
      let recovering = true, restored = false, listed = true;
      const check = () => {
        const film = f.rows().flatMap(r => r.items).find(c => c.id === 'film');
        const visible = !recovering && !pending && listed;
        if (!!film !== visible) f.errors.push(visible ? 'missing film' : 'unexpected film');
        if (stopped && film && film.progressSeconds !== 60) f.errors.push('lost newer stop');
      };
      f.box.subscribe(check);
      for (const step of sequence) {
        if (step === 'late') old.answer.resolve(undefined);
        if (step === 'recovery') {
          recovering = false;
          await f.land(0, snapshot());
        }
        if (step === 'newer') next = await f.write('film', { played: true }, () => { pending = true; });
        if (step === 'settle') {
          // Refusal restores only when it releases the last hold.
          restored = !accept && !recovering;
          pending = false;
          settled = true;
          if (accept) listed = false;
          if (accept) next!.answer.resolve(undefined);
          else next!.answer.reject(new Error('refused'));
        }
        if (step === 'answer') {
          if (settled) {
            recovering = false;
            if (!stopped && !restored) listed = false;
          }
          await f.land(1, snapshot(accept));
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

order('late acceptance cannot undo newer feedback refusal', async f => {
  const old = await f.write();
  await f.tick();
  await f.land(0, snapshot());
  const feedback = await f.write('film', { notInterested: true });
  feedback.answer.reject(new Error('refused'));
  await f.settle();
  old.answer.resolve(undefined);
  await f.settle();
  await f.land(1, snapshot(false));
  expect(f.ids()).toEqual(['film', 'other']);
});

for (const scope of ['show', 'season']) {
  const first = episodeShelf();
  const sibling = episodeShelf().items[0]!;
  Object.assign(sibling, { id: 'entry:sibling' });
  Object.assign(sibling.title, { id: 'sibling', episodeNumber: 2 });
  first.items.push(sibling);
  order(scope + ' recovery respects a newer stop only on its episode', async f => {
    await f.write(scope, { played: true });
    await f.tick();
    f.home.watched(stop());
    await f.land(0, snapshot(false));
    expect(f.ids()).toEqual(['film', 'other']);
    expect(f.rows()[0]?.items[0]?.progressSeconds).toBe(60);
  }, home([first]));
}

order('late listing cannot reverse a newer accepted removal', async f => {
  const old = await f.write();
  await f.tick();
  await f.land(0, snapshot());
  const newer = await f.write();
  newer.answer.resolve(undefined);
  expect(await newer.done).toBe('accepted');
  f.hidden.add('film');
  f.home.watched({ ...stop(), titleId: 'elsewhere' });
  old.answer.resolve(undefined);
  await f.settle();
  await f.land(1, snapshot());
  expect(f.ids()).toEqual(['other']);
});
