import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { windowsReleaseAssets } from '../windows-assets';

const version = '0.2.91';
const x64 = `Vela-Setup-${version}-x64.exe`;
const arm64 = `Vela-Setup-${version}-arm64.exe`;
const fixture = 'fictional installer bytes';
const hash = createHash('sha256').update(fixture).digest('hex');

async function inRelease(check: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'vela-windows-release-'));
  try { await check(dir); }
  finally { await rm(dir, { recursive: true, force: true }); }
}

test('publishes both architectures with their matching sidecars', async () => {
  await inRelease(async dir => {
    for (const name of [x64, arm64]) {
      await writeFile(join(dir, name), fixture);
      await writeFile(join(dir, name + '.sha256'), `${hash}  ${name}\n`);
    }
    expect(await windowsReleaseAssets(dir, version)).toEqual(
      [arm64, arm64 + '.sha256', x64, x64 + '.sha256'].map(name => join(dir, name)),
    );
  });
});

test('refuses missing sidecars, transplanted sidecars and changed installer bytes', async () => {
  await inRelease(async dir => {
    const installer = join(dir, x64);
    const sidecar = installer + '.sha256';
    await writeFile(installer, fixture);
    await expect(windowsReleaseAssets(dir, version)).rejects.toThrow('missing ' + x64 + '.sha256');
    await writeFile(sidecar, `${hash}  ${arm64}\n`);
    await expect(windowsReleaseAssets(dir, version)).rejects.toThrow('Invalid Windows installer checksum');
    await writeFile(sidecar, `${hash}  ${x64}\n`);
    await writeFile(installer, 'changed bytes');
    await expect(windowsReleaseAssets(dir, version)).rejects.toThrow('checksum mismatch');
  });
});

test('allows a web-only release and refuses orphaned or wrong-version Windows assets', async () => {
  await inRelease(async dir => {
    expect(await windowsReleaseAssets(dir, version)).toEqual([]);
    const orphan = join(dir, x64 + '.sha256');
    await writeFile(orphan, `${hash}  ${x64}\n`);
    await expect(windowsReleaseAssets(dir, version)).rejects.toThrow('missing ' + x64);
    await rm(orphan);
    await writeFile(join(dir, x64.replace(version, '0.2.90')), fixture);
    await expect(windowsReleaseAssets(dir, version)).rejects.toThrow('Unexpected Windows installer name');
  });
});
