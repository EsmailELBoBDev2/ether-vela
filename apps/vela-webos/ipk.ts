import { Buffer } from 'node:buffer';

export interface AppInfo {
  id: string;
  title: string;
  version: string;
  type: string;
  main: string;
  icon: string;
  largeIcon: string;
  splashBackground: string;
  resolution: string;
  disableBackHistoryAPI: boolean;
}

export function validateAppInfo(info: AppInfo): void {
  if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*){2,}$/.test(info.id)
      || !/^\d+\.\d+\.\d+$/.test(info.version) || !info.title.trim()
      || info.type !== 'web' || info.main !== 'index.html'
      || info.resolution !== '1920x1080' || info.disableBackHistoryAPI !== true) {
    throw new Error('Invalid Vela webOS application metadata');
  }
  for (const asset of [info.icon, info.largeIcon, info.splashBackground]) {
    if (!/^assets\/[a-z0-9-]+\.png$/.test(asset)) throw new Error('Invalid webOS app asset path');
  }
}

export function controlFile(info: AppInfo): string {
  validateAppInfo(info);
  return [
    `Package: ${info.id}`,
    `Version: ${info.version}`,
    'Section: misc',
    'Priority: optional',
    'Architecture: all',
    'webOS-Package-Format-Version: 2',
    '',
  ].join('\n');
}

export function ipkArchive(control: Uint8Array, data: Uint8Array): Buffer {
  const parts = [Buffer.from('!<arch>\n')];
  const members = [
    ['debian-binary', Buffer.from('2.0\n')],
    ['control.tar.gz', control],
    ['data.tar.gz', data],
  ] as const;
  for (const [name, body] of members) {
    const fields = [name.padEnd(16), '0'.padEnd(12), '0'.padEnd(6), '0'.padEnd(6),
      '100644'.padEnd(8), String(body.byteLength).padEnd(10)];
    parts.push(Buffer.from(fields.join('') + '`\n'), Buffer.from(body));
    if (body.byteLength % 2) parts.push(Buffer.from('\n'));
  }
  return Buffer.concat(parts);
}
