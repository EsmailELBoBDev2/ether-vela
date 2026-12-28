import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const compiler = process.platform === 'darwin' ? Bun.which('swiftc') : null;

(compiler ? test : test.skip)('Apple catalogue looks ahead and slows before the painted edge', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'vela-apple-collection-'));
  try {
    const source = join(import.meta.dir, '../ios/CollectionTravel.swift');
    const probe = join(scratch, 'main.swift');
    await Bun.write(probe, `
precondition(collectionRangeLead(distance: 20, pitch: 100, cardsPerStep: 6, elapsed: 0.02) == 19)
precondition(collectionRangeLead(distance: -20, pitch: 100, cardsPerStep: 6, elapsed: 0.02) == -19)
precondition(collectionRangeLead(distance: 10, pitch: 100, cardsPerStep: 6, elapsed: 0.01) == 19)
precondition(collectionRangeLead(distance: 1000, pitch: 100, cardsPerStep: 6, elapsed: 0.01) == 72)
precondition(collectionRangeLead(distance: 0, pitch: 100, cardsPerStep: 6, elapsed: 0) == 0)
precondition(collectionGlideOffset(from: 100, through: 600, at: 1000, elapsed: 0.02) == 120)
precondition(collectionGlideOffset(from: 100, through: 275, at: 1000, elapsed: 0.02) == 110)
precondition(collectionGlideOffset(from: 100, through: 100, at: 1000, elapsed: 0.02) == 100)
precondition(collectionGlideOffset(from: 100, through: 100.5, at: 1000, elapsed: 0.02) == 100.5)
`);
    const executable = join(scratch, 'range');
    const compile = Bun.spawn([compiler!, source, probe, '-o', executable], { stderr: 'pipe' });
    expect(await compile.exited, await new Response(compile.stderr).text()).toBe(0);
    const run = Bun.spawn([executable], { stderr: 'pipe' });
    expect(await run.exited, await new Response(run.stderr).text()).toBe(0);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}, 30000);
