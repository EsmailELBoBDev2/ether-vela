// Run with Bun and a scratch directory to print the lifecycle rows from main b0d9f270e.
import { $ } from 'bun';
import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';

const base = 'b0d9f270e0c031ae1db62c318ece76c24c51b13f';
if (!Bun.argv[2]) throw new Error('Supply a scratch directory');
const root = resolve(import.meta.dir, '../../../..');
const dir = mkdtempSync(resolve(Bun.argv[2], 'lifecycles-'));
await $`git -C ${root} archive ${base} packages/skin/src packages/core/src packages/core/package.json apps/vela-vega/src/tv-input.ts modules/vela-player/web/engine/video-info.ts | tar -x -C ${dir}`;
symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'), 'dir');
mkdirSync(join(dir, 'packages/node_modules/@vela'), { recursive: true });
symlinkSync(join(dir, 'packages/core'), join(dir, 'packages/node_modules/@vela/core'), 'dir');

const fixture = await Bun.file(join(import.meta.dir, 'player-hold.ts')).text();
// Main has no timeline owner. Only the session sequences run here.
const harness = fixture.split('// Recorded from ')[0].replace(/^const \{ playbackTimeline \} = .*$/m, '');
const file = join(dir, 'packages/skin/test/fixtures/record.ts');
await Bun.write(file, harness + `
test('record lifecycle rows', async () => {
  for (const os of ['ios', 'android']) {
    for (const tv of [true, false]) {
      Platform.OS = os;
      Platform.isTV = tv;
      console.log(os, tv, JSON.stringify(await lifecycleChecksums()));
    }
  }
});
`);
await $`${process.execPath} test ${file} -t 'record lifecycle rows'`;
