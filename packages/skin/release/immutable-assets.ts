import { readFile } from 'node:fs/promises';

// Keep the whole release asset trees stable, including the paths retained by
// Ether's installer (internal/veladist/install.go). The skin catalog is mutable.
export function isImmutableAsset(path: string): boolean {
  return path.startsWith('_expo/static/') || path.startsWith('assets/')
    || path.startsWith('player/') || path.startsWith('skins/') && path !== 'skins/catalog.json'
    || /^loader-[^/]*$/.test(path) && path.split(/[-.@]/).some(token => /^[a-f0-9]{16,}$/i.test(token));
}

export interface AssetDigest {
  path: string;
  sha256: string;
}

export type PublishedAssets = Record<string, string[]>;

export const publishedAssetsPath = 'packages/skin/release/immutable-assets.published.json';

// Return new paths only after checking the entire inventory. Existing entries
// can never be overwritten. A historically collided path can't be reused.
export function checkImmutableAssets(files: readonly AssetDigest[], published: PublishedAssets): AssetDigest[] {
  const newFiles: AssetDigest[] = [];
  const conflicts: string[] = [];
  for (const file of files) {
    if (!isImmutableAsset(file.path)) continue;
    const known = Object.hasOwn(published, file.path) ? published[file.path] : undefined;
    if (!known) newFiles.push(file);
    else if (known.length !== 1 || known[0] !== file.sha256) conflicts.push(file.path);
  }
  if (conflicts.length) {
    throw new Error(`Immutable asset URL has different content. Use a new asset version or fingerprint:\n${conflicts.join('\n')}`);
  }
  return newFiles;
}

export async function readPublishedAssets(path: string): Promise<PublishedAssets> {
  const published = JSON.parse(await readFile(path, 'utf8'));
  if (!published || typeof published !== 'object' || Array.isArray(published)
    || Object.entries(published).some(([path, digests]) => !isImmutableAsset(path)
      || !Array.isArray(digests) || !digests.length
      || digests.some(digest => typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest)))) {
    throw new Error(`Invalid published asset history: ${path}`);
  }
  return published;
}
