import { expect, test } from 'bun:test';
import { items } from '../src/screen/items';
import type { Ctx, Env } from '../src/vocabulary';

test('progressFirst stably groups Home progress before applying a limit and preserves row identity', () => {
  const rows = ['recent', 'nextUp', 'popular', 'continue'].map((purpose, i) => ({
    id: String(i), key: 'duplicate', purpose, nextCursor: String(i),
  }));
  const env = { home: { rows } } as unknown as Env;
  const read = (progressFirst?: boolean, limit = 4) =>
    items({ over: 'home.rows', limit }, {} as Ctx, env, progressFirst);
  const original = read();
  expect(original.map(c => c.row?.id)).toEqual(['0', '1', '2', '3']);
  const ordered = read(true);
  expect(ordered.map(c => c.index)).toEqual([0, 1, 2, 3]);
  expect(ordered.map(c => c.key)).toEqual([1, 3, 0, 2].map(i => original[i]!.key));
  expect(read(true, 2).map(c => c.row?.nextCursor)).toEqual(['1', '3']);
  expect(read(false)).toEqual(original);
});
