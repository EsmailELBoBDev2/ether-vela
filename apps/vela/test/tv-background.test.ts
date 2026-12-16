import { expect, test } from 'bun:test';
import { join } from 'node:path';

test('TV host background notifications and pending input', () => {
  // Isolate the native module stand-ins and platform startup from other tests.
  const result = Bun.spawnSync([process.execPath, 'test', join(import.meta.dir, 'fixtures/tv-background.ts')]);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});
