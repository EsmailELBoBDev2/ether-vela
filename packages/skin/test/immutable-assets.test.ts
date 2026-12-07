import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { inventory } from '../../../tools/release/inventory';
import { checkImmutableAssets } from '../release/immutable-assets';
import { readManifestFiles, recordImmutableAssets } from '../release/record-immutable-assets';
import published from '../release/immutable-assets.published.json';

test('a document whose bytes change must use a new immutable path', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vela-immutable-assets-'));
  try {
    const path = 'skins/example/1.0.0/document.json';
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), '{"fit":"cover"}');
    const [original] = await inventory(root);
    const history = { [path]: [original!.sha256] };
    expect(checkImmutableAssets(await inventory(root), history)).toEqual([]);

    await writeFile(join(root, path), '{"fit":"contain"}');
    const changed = await inventory(root);
    expect(() => checkImmutableAssets(changed, history)).toThrow(path);

    const newPath = 'skins/example/1.0.1/document.json';
    const next = { ...changed[0]!, path: newPath };
    expect(checkImmutableAssets([next], history)).toEqual([next]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test.each([
  'skins/latenight/1.0.28/document.json',
  'skins/marquee/1.0.27/document.json',
] as const)('either published digest for %s conflicts with the other', path => {
  const digests = published[path];
  expect(digests).toHaveLength(2);
  for (const sha256 of digests) {
    expect(() => checkImmutableAssets([{ path, sha256 }], published)).toThrow(path);
  }
});

test.each([
  '_expo/static/js/web/app-abc0123456789def.js',
  'assets/abc0123456789def.png',
  `player/${'a'.repeat(64)}/libraries/decoder.wasm`,
  `skins/assets/${'b'.repeat(64)}.svg`,
  'loader-abc0123456789def.js',
])('a changed payload at %s cannot reuse its path', path => {
  const history = { [path]: ['a'.repeat(64)] };
  expect(() => checkImmutableAssets([{ path, sha256: 'b'.repeat(64) }], history)).toThrow(path);
});

test('the skin catalog and app shell may change at a stable path', () => {
  const files = ['skins/catalog.json', 'sw.js', 'index.html'].map(path => ({ path, sha256: 'b'.repeat(64) }));
  const history = Object.fromEntries(files.map(({ path }) => [path, ['a'.repeat(64)]]));
  expect(checkImmutableAssets(files, history)).toEqual([]);
});

test('recording only adds new immutable URLs', () => {
  const path = 'skins/example/1.0.0/document.json';
  const existing = { path, sha256: 'a'.repeat(64) };
  const fresh = { path: 'skins/example/1.0.1/document.json', sha256: 'b'.repeat(64) };
  const history = { [path]: [existing.sha256] };
  expect(checkImmutableAssets([existing, fresh, { path: 'index.html', sha256: fresh.sha256 }], history)).toEqual([fresh]);
  expect(history).toEqual({ [path]: [existing.sha256] });
});

test('release inventories reject duplicate paths instead of recording one digest arbitrarily', () => {
  const path = 'skins/example/1.0.0/document.json';
  const files = [{ path, sha256: 'a'.repeat(64) }, { path, sha256: 'b'.repeat(64) }];
  expect(() => readManifestFiles(JSON.stringify({ schemaVersion: 1, files }))).toThrow(path);
});

test('recording is idempotent and a collision leaves the record unchanged', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vela-published-assets-'));
  try {
    const record = join(dir, 'assets.json');
    await writeFile(record, '{}');
    const fresh = { path: 'skins/example/1.0.0/document.json', sha256: 'a'.repeat(64) };
    expect(await recordImmutableAssets(record, [fresh])).toBe(1);
    const recorded = await readFile(record, 'utf8');
    expect(JSON.parse(recorded)).toEqual({ [fresh.path]: [fresh.sha256] });
    expect(await recordImmutableAssets(record, [fresh])).toBe(0);
    await expect(recordImmutableAssets(record, [
      { ...fresh, path: 'skins/example/1.0.1/document.json' },
      { ...fresh, sha256: 'b'.repeat(64) },
    ])).rejects.toThrow(fresh.path);
    expect(await readFile(record, 'utf8')).toBe(recorded);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
