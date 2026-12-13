import { expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { staticTarGzip } from '../archive';
import { normalizeStaticTree } from '../archive-modes.mjs';

test('static release archives replace source modes without modifying the staged files', () => {
  const root = mkdtempSync(join(tmpdir(), 'vela-static-archive-'));
  try {
    const dir = join(root, 'assets');
    const file = join(dir, 'bundle.js');
    mkdirSync(dir);
    writeFileSync(file, 'window.loaded = true;');
    chmodSync(dir, 0o700);
    chmodSync(file, 0o700);
    const archive = staticTarGzip(root, ['.']);
    const tar = (args: string[]) => {
      const result = Bun.spawnSync(['tar', ...args, '-f', '-'], { stdin: archive });
      expect(result.exitCode).toBe(0);
      return result.stdout.toString();
    };
    const listing = tar(['--numeric-owner', '-tvz']).trim().split('\n');
    expect(listing).toHaveLength(3);
    expect(listing.map(line => line.split(/\s+/)[0])).toEqual([
      'drwxr-xr-x', 'drwxr-xr-x', '-rw-r--r--',
    ]);
    for (const line of listing) expect(line).toMatch(/\s(?:0\/0|0\s+0\s+0)\s/);
    expect(tar(['-xOz'])).toBe('window.loaded = true;');
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o700);

    normalizeStaticTree(root);
    expect(statSync(root).mode & 0o777).toBe(0o755);
    expect(statSync(dir).mode & 0o777).toBe(0o755);
    expect(statSync(file).mode & 0o777).toBe(0o644);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
