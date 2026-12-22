import { afterEach, expect, test } from 'bun:test';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeReadable } from '../after-pack.js';

let root = '';
afterEach(() => { if (root) rmSync(root, { recursive: true, force: true }); });
const mode = (...parts: string[]) => (lstatSync(join(root, ...parts)).mode & 0o777).toString(8);

test('a package built under a private umask opens for every account', () => {
  root = mkdtempSync(join(tmpdir(), 'vela-permissions-'));
  mkdirSync(join(root, 'resources', 'native-linux'), { recursive: true });
  writeFileSync(join(root, 'resources', 'app.asar'), '');
  writeFileSync(join(root, 'resources', 'native-linux', 'vela-mpv'), '');
  symlinkSync('missing', join(root, 'resources', 'link'));
  chmodSync(join(root, 'resources', 'app.asar'), 0o600);
  chmodSync(join(root, 'resources', 'native-linux', 'vela-mpv'), 0o700);
  chmodSync(join(root, 'resources', 'native-linux'), 0o700);
  chmodSync(join(root, 'resources'), 0o700);
  chmodSync(root, 0o700);

  makeReadable(root);

  expect(mode()).toBe('755');
  expect(mode('resources')).toBe('755');
  expect(mode('resources', 'native-linux')).toBe('755');
  expect(mode('resources', 'native-linux', 'vela-mpv')).toBe('755');
  expect(mode('resources', 'app.asar')).toBe('644');
});
