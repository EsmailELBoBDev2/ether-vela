import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const compiler = process.platform === 'darwin' ? Bun.which('swiftc') : null;

(compiler ? test : test.skip)('Apple catalogue requests ahead in either direction with a bounded lookahead', async () => {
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
