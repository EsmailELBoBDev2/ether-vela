import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ensureMediaOutput } from '../scripts/media-output';

test('a missing standalone fixture is published once and later runs skip generation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vela-media-'));
  try {
    const file = join(dir, 'direct.mkv');
    await ensureMediaOutput(file, output => Bun.write(output, 'matroska'));
    await ensureMediaOutput(file, () => { throw new Error('Existing fixture should be skipped'); });
    expect(await Bun.file(file).text()).toBe('matroska');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an incomplete rendition gets its missing files while keeping its existing playlist and segments', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vela-media-'));
  try {
    const playlist = join(dir, 'index.m3u8');
    const original = '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\nseg-000.m4s\nseg-001.m4s\n';
    await Bun.write(playlist, original);
    await Bun.write(join(dir, 'seg-000.m4s'), 'existing segment');
    await ensureMediaOutput(playlist, async output => {
      const staged = dirname(output);
      await Bun.write(output, original + '#EXT-X-ENDLIST\n');
      await Bun.write(join(staged, 'init.mp4'), 'restored init');
      await Bun.write(join(staged, 'seg-000.m4s'), 'regenerated segment');
      await Bun.write(join(staged, 'seg-001.m4s'), 'restored segment');
    });
    expect(await Bun.file(playlist).text()).toBe(original);
    expect(await Bun.file(join(dir, 'seg-000.m4s')).text()).toBe('existing segment');
    expect(await Bun.file(join(dir, 'init.mp4')).text()).toBe('restored init');
    expect(await Bun.file(join(dir, 'seg-001.m4s')).text()).toBe('restored segment');
    await ensureMediaOutput(playlist, () => { throw new Error('Complete rendition should be skipped'); });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
