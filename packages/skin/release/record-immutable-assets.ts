import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { safePath } from '../../../tools/release/inventory';
import { checkImmutableAssets, publishedAssetsPath, readPublishedAssets, type AssetDigest } from './immutable-assets';

export function readManifestFiles(text: string): AssetDigest[] {
  const manifest = JSON.parse(text);
  if (manifest?.schemaVersion !== 1 || !Array.isArray(manifest.files) || !manifest.files.length) {
    throw new Error('Expected a web release inventory');
  }
  const seen = new Set<string>();
  for (const file of manifest.files) {
    safePath(file.path);
    if (typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256) || seen.has(file.path)) {
      throw new Error(`Invalid release inventory record: ${file.path}`);
    }
    seen.add(file.path);
  }
  return manifest.files;
}

export async function recordImmutableAssets(path: string, files: readonly AssetDigest[]): Promise<number> {
  const published = await readPublishedAssets(path);
  const additions = checkImmutableAssets(files, published);
  if (!additions.length) return 0;

  for (const { path, sha256 } of additions) published[path] = [sha256];
  const lines = Object.keys(published).sort().map(path =>
    `  ${JSON.stringify(path)}: ${JSON.stringify(published[path])}`);
  const temp = await mkdtemp(join(dirname(path), '.published-'));
  try {
    const output = join(temp, 'assets.json');
    await writeFile(output, `{\n${lines.join(',\n')}\n}\n`);
    await rename(output, path);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
  return additions.length;
}

if (import.meta.main) {
  const [manifestPath, ...extra] = process.argv.slice(2);
  if (!manifestPath || extra.length) {
    throw new Error('Usage: bun packages/skin/release/record-immutable-assets.ts <web manifest>');
  }
  const path = resolve(import.meta.dir, '../../..', publishedAssetsPath);
  const files = readManifestFiles(await readFile(manifestPath, 'utf8'));
  const added = await recordImmutableAssets(path, files);
  console.log(`Recorded ${added} new immutable asset paths in ${publishedAssetsPath}`);
}
