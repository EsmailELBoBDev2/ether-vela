import { describe, expect, test } from 'bun:test';
import type { Row, Card } from '../src/models';
import { canSeeAll, mergeRow, Rows } from '../src/store/rows';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { Session } from '../src/store/session';
import { VelaError } from '../src/adapter/errors';
const card = (id: string) => ({ id, kind: 'movie' } as Card);
const row = (items = [card('1')]): Row => ({ id: 'r', name: 'Shelf', purpose: 'recommendation', items, nextCursor: '', continuation: 'exhausted', receipt: '', previewOnFocus: false, presentation: '', layout: 'standard', personal: false });
describe('row See all', () => {
  test('preserves legacy continuation and locally truncated list rules', () => {
    expect(canSeeAll(row())).toBe(false);
    expect(canSeeAll({ ...row(), continuation: 'unknown' })).toBe(false);
    expect(canSeeAll({ ...row(), continuation: 'more' })).toBe(true);
    expect(canSeeAll({ ...row(), nextCursor: 'next' })).toBe(true);
    expect(canSeeAll(row([card('1'), card('2')]), 1)).toBe(true);
  });
  test('an explicit See all link works on an exhausted shelf with every card visible', () => {
    const collectionId = 'collection-id';
    const seeAll = { href: `/vela/v0/libraries/movies/items?collectionId=${collectionId}` };
    const shelf = { ...row(), collectionId };
    expect(canSeeAll({ ...shelf, seeAll })).toBe(true);
    expect(canSeeAll(shelf)).toBe(false);
  });
  test('merges pages in order, deduplicates, and rejects stalled cursors', () => {
    const first = { ...row(), nextCursor: 'a', continuation: 'more' as const };
    const result = mergeRow(first, row([card('1'), card('2'), card('2')]));
    expect(result.items.map(i => i.id)).toEqual(['1', '2']);
    expect(result.continuation).toBe('exhausted');
    expect(() => mergeRow(first, first)).toThrow('Invalid row continuation');
    expect(() => mergeRow(first, { ...first, nextCursor: '' })).toThrow();
  });
  test('seed is request-free, concurrent reads coalesce, reset drops late replies', async () => {
    const box = new StateBox({ rows: {} } as VelaState);
    let reset = () => {};
    let resolve!: (value: any) => void;
    let calls = 0;
    const session = { epoch: 0, onReset: (fn: () => void) => { reset = fn; }, ready: async () => ({ adapter: { row: () => { calls++; return new Promise(r => { resolve = r; }); } }, images: async () => undefined }) } as unknown as Session;
    const rows = new Rows(box, session, () => 320);
    rows.seed({ ...row(), continuation: 'more', nextCursor: 'a' });
    expect(calls).toBe(0);
    const read = rows.load('r', true);
    await Promise.resolve();
    await rows.load('r', true);
    expect(calls).toBe(1);
    session.epoch++; reset();
    resolve({ id: 'r', name: 'Shelf', receiptToken: '', items: [], continuation: 'exhausted' });
    await read;
    expect(box.get().rows).toEqual({});
  });
});

test('row store follows cursors and stops after exhaustion', async () => {
  const box = new StateBox({ rows: {} } as VelaState);
  const calls: unknown[][] = [];
  const session = { epoch: 0, onReset: () => {}, ready: async () => ({ adapter: { row: async (...args: unknown[]) => {
    calls.push(args);
    return { id: 'r', name: 'Renamed upstream', receiptToken: '', items: [], continuation: 'exhausted' };
  } }, images: async () => undefined }) } as unknown as Session;
  const store = new Rows(box, session, () => 320);
  store.seed({ ...row(), continuation: 'more', nextCursor: 'cursor-1' });
  await store.load('r', true);
  expect(calls).toEqual([['r', 'cursor-1', 60]]);
  expect(box.get().rows.r?.value).toMatchObject({ name: 'Shelf', continuation: 'exhausted' });
  await store.load('r', true);
  expect(calls.length).toBe(1);
});

test('failed continuation retains its page and can be retried', async () => {
  const box = new StateBox({ rows: {} } as VelaState);
  let fail = true;
  const session = { epoch: 0, onReset: () => {}, ready: async () => ({ adapter: { row: async () => {
    if (fail) throw new Error('offline');
    return { id: 'r', name: 'Shelf', receiptToken: '', items: [], continuation: 'exhausted' };
  } }, images: async () => undefined }) } as unknown as Session;
  const store = new Rows(box, session, () => 320);
  store.seed({ ...row(), continuation: 'more', nextCursor: 'cursor-1' });
  await store.load('r', true);
  expect(box.get().rows.r).toMatchObject({ load: 'failed', value: { nextCursor: 'cursor-1' } });
  fail = false;
  await store.load('r', true);
  expect(box.get().rows.r?.load).toBe('ready');
});

test('a page read refused because the libraries Home trusted changed meanwhile reads again, not expired', async () => {
  const box = new StateBox({ rows: {}, home: { value: undefined } } as unknown as VelaState);
  let trust = 0;
  let calls = 0;
  const session = { epoch: 0, onReset: () => {}, ready: async () => ({ adapter: { row: async () => {
    if (++calls === 1) { trust++; throw new VelaError({ class: 'transient', code: 'lookup_superseded', message: 'Signed in again meanwhile' } as never, 409); }
    return { id: 'r', name: 'Shelf', receiptToken: '', items: [], continuation: 'exhausted' };
  } }, images: async () => undefined }) } as unknown as Session;
  const rows = new Rows(box, session, () => 320, async () => undefined, undefined, () => trust);
  await rows.load('r');
  expect(box.get().rows.r?.load).toBe('ready');
  expect(calls).toBe(2);
});

test('a page read refused after the session changed (sign-out, another server) is not read again', async () => {
  const box = new StateBox({ rows: {}, home: { value: undefined } } as unknown as VelaState);
  let trust = 0;
  let calls = 0;
  let reset = () => {};
  const session = { epoch: 0, onReset: (fn: () => void) => { reset = fn; }, ready: async () => ({ adapter: { row: async () => {
    // Read again (as it should not be): answered, so the test ends.
    if (++calls > 3) return { id: 'r', name: 'Shelf', receiptToken: '', items: [], continuation: 'exhausted' };
    // Signed out (or another server chosen) meanwhile: a new session, and Home trusts nothing it named.
    session.epoch++; trust++; reset();
    throw new VelaError({ class: 'transient', code: 'lookup_superseded', message: 'Signed in again meanwhile' } as never, 409);
  } }, images: async () => undefined }) } as unknown as Session;
  const rows = new Rows(box, session, () => 320, async () => undefined, undefined, () => trust);
  await rows.load('r');
  expect(calls).toBe(1);
  expect(box.get().rows.r?.load).not.toBe('loading');
});

describe('a library\'s own See all page when the viewer first hides another library', () => {
  const titles = (from: number, count: number) => Array.from({ length: count }, (_, i) => ({ id: `t${from + i}`, kind: 'movie', title: `T ${from + i}` }));
  const wire = (from: number, count: number) => titles(from, count).map(({ id, title }) => ({ kind: 'title', title: { id, kind: 'movie', name: title, artwork: [] } as never, receiptToken: '' }));
  const library = (): Row => ({ ...row(titles(0, 120) as unknown as Card[]), id: 'library:A:latest', name: 'Latest', continuation: 'more', nextCursor: 'c120' });

  test('its next page, in flight at the hide, is added to the cards it holds', async () => {
    const box = new StateBox({ rows: {}, home: { value: undefined } } as unknown as VelaState);
    let trust = 0;
    const answer = Promise.withResolvers<void>();
    const calls: unknown[][] = [];
    const session = { epoch: 0, onReset: () => {}, ready: async () => ({ adapter: { row: async (...args: unknown[]) => {
      calls.push(args);
      await answer.promise;
      return { id: 'library:A:latest', name: 'Latest', receiptToken: '', items: wire(120, 60), continuation: 'more', nextCursor: 'c180' };
    } }, images: async () => undefined }) } as unknown as Session;
    const rows = new Rows(box, session, () => 320, async () => undefined, undefined, () => trust);
    rows.seed(library());
    const more = rows.load('library:A:latest', true);
    await Promise.resolve();
    // The viewer hides library B: Home trusts afresh and keeps this page (Home.distrustLibraries).
    trust++;
    answer.resolve();
    await more;
    expect(calls).toEqual([['library:A:latest', 'c120', 60]]);
    expect(box.get().rows['library:A:latest']).toMatchObject({ load: 'ready', value: { nextCursor: 'c180' } });
    expect(box.get().rows['library:A:latest']!.value!.items.length).toBe(180);
  });

  test('its next page, refused at the hide, keeps the cards and cursor it holds and reads that page on Try again', async () => {
    const box = new StateBox({ rows: {}, home: { value: undefined } } as unknown as VelaState);
    let trust = 0;
    const calls: unknown[][] = [];
    const session = { epoch: 0, onReset: () => {}, ready: async () => ({ adapter: { row: async (...args: unknown[]) => {
      calls.push(args);
      if (calls.length === 1) { trust++; throw new Error('offline'); }
      return { id: 'library:A:latest', name: 'Latest', receiptToken: '', items: wire(120, 60), continuation: 'exhausted' };
    } }, images: async () => undefined }) } as unknown as Session;
    const rows = new Rows(box, session, () => 320, async () => undefined, undefined, () => trust);
    rows.seed(library());
    await rows.load('library:A:latest', true);
    expect(box.get().rows['library:A:latest']).toMatchObject({ load: 'failed', value: { nextCursor: 'c120' } });
    expect(box.get().rows['library:A:latest']!.value!.items.length).toBe(120);
    await rows.load('library:A:latest', true);
    expect(calls).toEqual([['library:A:latest', 'c120', 60], ['library:A:latest', 'c120', 60]]);
    expect(box.get().rows['library:A:latest']!.value!.items.length).toBe(180);
  });
});
