import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { controlFile, ipkArchive, validateAppInfo, type AppInfo } from './ipk';

const here = import.meta.dir;
const vela = resolve(here, '../vela');
const output = resolve(process.argv[2] ?? join(here, 'dist'));
const stage = await mkdtemp(join(tmpdir(), 'vela-webos-'));

function command(args: string[], cwd: string, env?: NodeJS.ProcessEnv) {
  const result = Bun.spawnSync(args, { cwd, env, stdout: 'inherit', stderr: 'inherit' });
  if (result.exitCode !== 0) throw new Error(`${args[0]} exited with status ${result.exitCode}`);
}

try {
  const info: AppInfo = {
    ...await Bun.file(join(here, 'appinfo.json')).json(),
    version: (await Bun.file(join(vela, 'app.json')).json()).expo.version,
  };
  validateAppInfo(info);
  const data = join(stage, 'data');
  const app = join(data, 'usr/palm/applications', info.id);
  const metadata = join(data, 'usr/palm/packages', info.id);
  const control = join(stage, 'control');
  await mkdir(app, { recursive: true });
  await mkdir(metadata, { recursive: true });
  await mkdir(control);
  command([process.execPath, 'run', 'expo', 'export', '--platform', 'web', '--output-dir', app], vela, {
    ...process.env,
    CI: '1',
    EXPO_NO_DOTENV: '1',
    EXPO_NO_BUNDLE_SPLITTING: '1',
    VELA_INSTALLED_WEB: '1',
    VELA_WEB_BASE: '.',
    EXPO_PUBLIC_VELA_PLAYER_ASSETS: '',
    EXPO_PUBLIC_VELA_SERVER: '',
    EXPO_PUBLIC_VELA_USER: '',
    EXPO_PUBLIC_VELA_PASSWORD: '',
    EXPO_PUBLIC_VELA_MOCK: '',
    EXPO_PUBLIC_VELA_START_ROUTES: '',
    EXPO_PUBLIC_VELA_SKIN: '',
    EXPO_PUBLIC_VELA_APP_VERSION: info.version,
  });
  const entry = join(app, 'index.html');
  const html = (await Bun.file(entry).text())
    .replace(/<(?:script|link)\b[^>]*(?:boot-handoff\.js|pwa\.js|manifest\.webmanifest|vela-icon-180\.png)[^>]*>(?:<\/script>)?/g, '')
    .replace(/<head>/, '<head><script src="./host.js"></script>')
    .replace('href="/vela/favicon.ico"', 'href="./favicon.ico"')
    .replace(/(src|href)="\/(?!\/)/g, '$1="./');
  await Bun.write(entry, html);
  const host = await Bun.build({ entrypoints: [join(here, 'host.ts')], target: 'browser', format: 'iife', outdir: app });
  if (!host.success) throw new Error('Could not bundle the webOS host');
  await cp(join(here, 'assets'), join(app, 'assets'), { recursive: true });
  await Bun.write(join(app, 'appinfo.json'), JSON.stringify(info, null, 2) + '\n');
  await Bun.write(join(metadata, 'packageinfo.json'), JSON.stringify({
    id: info.id, version: info.version, app: info.id, services: [],
  }) + '\n');
  await Bun.write(join(control, 'control'), controlFile(info));

  const controlTar = join(stage, 'control.tar.gz');
  const dataTar = join(stage, 'data.tar.gz');
  const tarEnvironment = { ...process.env, COPYFILE_DISABLE: '1' };
  command(['tar', '--format', 'ustar', '-czf', controlTar, 'control'], control, tarEnvironment);
  command(['tar', '--format', 'ustar', '-czf', dataTar, 'usr'], data, tarEnvironment);
  const file = join(output, `${info.id}_${info.version}_all.ipk`);
  await mkdir(output, { recursive: true });
  await Bun.write(file, ipkArchive(await Bun.file(controlTar).bytes(), await Bun.file(dataTar).bytes()));
  console.log(file);
} finally {
  await rm(stage, { recursive: true, force: true });
}
