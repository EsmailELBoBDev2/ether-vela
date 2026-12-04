import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(import.meta.dir, '../../e2e-gate.sh');

test('the release gate requires an explicitly supplied environment file', () => {
  const run = Bun.spawnSync(['sh', script], { env: { PATH: process.env.PATH } });
  expect(run.exitCode).toBe(2);
  expect(run.stderr.toString()).toContain('Set VELA_E2E_ENV or pass the path');
});

test('the release gate accepts a local dotenv filename by environment or argument', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vela-e2e-config-'));
  try {
    writeFileSync(join(dir, 'viewer.env'), '', { mode: 0o600 });
    const env = { PATH: process.env.PATH };
    const byArgument = Bun.spawnSync(['sh', script, 'viewer.env'], { cwd: dir, env });
    const byEnvironment = Bun.spawnSync(['sh', script], { cwd: dir, env: { ...env, VELA_E2E_ENV: 'viewer.env' } });
    for (const run of [byArgument, byEnvironment]) {
      expect(run.exitCode).not.toBe(0);
      expect(run.stderr.toString()).toContain('VELA_E2E_SERVER is required');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
