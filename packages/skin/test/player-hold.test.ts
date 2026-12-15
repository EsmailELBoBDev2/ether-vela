import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('timeline steps and player shortcuts across remote and keyboard hosts', () => {
  // Keep the native and hook stand-ins out of other skin tests.
  const result = Bun.spawnSync([process.execPath, 'test', join(import.meta.dir, 'fixtures/player-hold.ts')]);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});
