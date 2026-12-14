import { normalizeStaticUstar } from './archive-modes.mjs';

export function staticTarGzip(
  directory: string,
  entries: string[],
  env: Record<string, string | undefined> = process.env,
) {
  const tar = Bun.spawnSync(['tar', '--format=ustar', '-cf', '-', '--', ...entries], {
    cwd: directory,
    env: { ...env, COPYFILE_DISABLE: '1' },
    stderr: 'inherit',
  });
  if (!tar.success) throw new Error(`Could not archive ${directory}`);
  return Bun.gzipSync(normalizeStaticUstar(tar.stdout));
}
