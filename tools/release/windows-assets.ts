import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

/** Verify and return complete Windows asset pairs before making a versioned release public. */
export async function windowsReleaseAssets(directory: string, version: string): Promise<string[]> {
  const names = (await readdir(directory)).filter(name => /^vela-setup-.*\.exe(?:\.sha256)?$/i.test(name));
  const pairs = new Set(names.map(name => name.replace(/\.sha256$/i, '')));
  const allowed = new Set(['x64', 'arm64'].map(arch => `Vela-Setup-${version}-${arch}.exe`));
  const uploads: string[] = [];
  for (const name of [...pairs].sort()) {
    if (!allowed.has(name)) throw new Error(`Unexpected Windows installer name: ${name}`);
    const sidecar = name + '.sha256';
    if (!names.includes(name)) throw new Error(`Windows release is missing ${name}`);
    if (!names.includes(sidecar)) throw new Error(`Windows release is missing ${sidecar}`);

    const installerPath = join(directory, name);
    const sidecarPath = join(directory, sidecar);
    const text = await readFile(sidecarPath, 'utf8');
    const line = text.replace(/\r?\n$/, '');
    const checksum = line.slice(0, 64);
    if (!/^[a-f0-9]{64}$/i.test(checksum) || line.slice(64) !== '  ' + name)
      throw new Error(`Invalid Windows installer checksum file: ${sidecar}`);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(installerPath)) hash.update(chunk);
    if (hash.digest('hex') !== checksum.toLowerCase()) throw new Error(`Windows installer checksum mismatch: ${name}`);
    uploads.push(installerPath, sidecarPath);
  }
  return uploads;
}
