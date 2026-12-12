import { expect, test } from 'bun:test';
import { Buffer } from 'node:buffer';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { staticTarGzip } from '../../../packages/release/archive';
import appinfo from '../appinfo.json';
import { controlFile, ipkArchive, validateAppInfo } from '../ipk';

test('declares a local TV app with launcher assets sized for webOS', async () => {
  expect(() => validateAppInfo(appinfo)).not.toThrow();
  expect(() => validateAppInfo({ ...appinfo, main: 'https://example.org' })).toThrow();
  expect(() => validateAppInfo({ ...appinfo, version: '1.0.0-beta' })).toThrow();
  for (const [file, width, height] of [
    [appinfo.icon, 80, 80], [appinfo.largeIcon, 130, 130], [appinfo.splashBackground, 1920, 1080],
  ] as const) {
    const png = Buffer.from(await Bun.file(join(import.meta.dir, '..', file)).bytes());
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height]);
  }
});

test('an ar reader extracts the IPK members and tar reads the metadata and app files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vela-ipk-test-'));
  const run = (args: string[]) => {
    const result = Bun.spawnSync(args, { cwd: dir });
    expect(result.stderr.toString()).toBe('');
    expect(result.exitCode).toBe(0);
    return result.stdout;
  };
  try {
    const base = `usr/palm/applications/${appinfo.id}`;
    await Bun.write(join(dir, 'control'), controlFile(appinfo));
    await Bun.write(join(dir, base, 'appinfo.json'), JSON.stringify(appinfo));
    const entry = `${base}/index.html`;
    await Bun.write(join(dir, entry), '<!doctype html>');
    for (const path of ['control', `${base}/appinfo.json`, entry]) chmodSync(join(dir, path), 0o600);
    for (const path of ['usr', 'usr/palm', 'usr/palm/applications', base]) chmodSync(join(dir, path), 0o700);
    const control = staticTarGzip(dir, ['control']);
    const data = staticTarGzip(dir, ['usr']);
    await Bun.write(join(dir, 'vela.ipk'), ipkArchive(control, data));
    expect(run(['ar', 't', 'vela.ipk']).toString().trim().split('\n')).toEqual([
      'debian-binary', 'control.tar.gz', 'data.tar.gz',
    ]);
    run(['ar', 'x', 'vela.ipk']);
    expect(await Bun.file(join(dir, 'debian-binary')).text()).toBe('2.0\n');
    for (const [archive, count] of [['control.tar.gz', 1], ['data.tar.gz', 6]] as const) {
      const listing = run(['tar', '--numeric-owner', '-tvzf', archive]).toString().trim().split('\n');
      expect(listing).toHaveLength(count);
      for (const line of listing) {
        expect(line).toMatch(/^(?:-rw-r--r--|drwxr-xr-x)\s+(?:0\/0|0\s+0\s+0)\s/);
      }
    }
    const index = run(['tar', '-tvzf', 'data.tar.gz', entry]).toString();
    expect(index).toStartWith('-rw-r--r--');
    expect(run(['tar', '-xOzf', 'data.tar.gz', entry]).toString()).toBe('<!doctype html>');
    expect(run(['tar', '-xOzf', 'control.tar.gz', 'control']).toString()).toContain('webOS-Package-Format-Version: 2\n');
    expect(JSON.parse(run(['tar', '-xOzf', 'data.tar.gz', `${base}/appinfo.json`]).toString())).toEqual(appinfo);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
