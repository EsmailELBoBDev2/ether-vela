import { link, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

async function addFile(source: string, target: string) {
  try { await link(source, target); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
}

async function complete(dir: string, name: string) {
  const file = Bun.file(join(dir, name));
  if (!await file.exists()) return false;
  if (name !== 'index.m3u8') return true;
  const playlist = await file.text();
  const segments = playlist.split(/\r?\n/).filter(line => line && !line.startsWith('#'));
  const init = /#EXT-X-MAP:URI="([^"]+)"/.exec(playlist)?.[1];
  const files = init ? [init, ...segments] : segments;
  return files.length > 0 && (await Promise.all(files.map(path => Bun.file(join(dir, path)).exists()))).every(Boolean);
}

/** Stage one file or rendition, then publish missing files with the playlist last. */
export async function ensureMediaOutput(target: string, generate: (output: string) => Promise<unknown>) {
  const dir = dirname(target);
  const name = basename(target);
  if (await complete(dir, name)) return;
  await mkdir(dir, { recursive: true });
  const work = await mkdtemp(join(dir, '.media-'));
  try {
    const output = join(work, name);
    await generate(output);
    for (const file of await readdir(work)) {
      if (file !== name) await addFile(join(work, file), join(dir, file));
    }
    await addFile(output, target);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
