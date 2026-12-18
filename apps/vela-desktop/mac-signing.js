const { execFileSync, spawnSync } = require('node:child_process');
const { closeSync, existsSync, openSync, readdirSync, readSync } = require('node:fs');
const { join, relative } = require('node:path');

const machOMagic = new Set(['feedface', 'cefaedfe', 'feedfacf', 'cffaedfe', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca']);

function isMachO(file) {
  const bytes = Buffer.alloc(4);
  const descriptor = openSync(file, 'r');
  try {
    if (readSync(descriptor, bytes) !== bytes.length) return false;
  } finally {
    closeSync(descriptor);
  }
  const magic = bytes.toString('hex');
  if (magic === 'cafebabe') {
    // Java class files share the universal Mach-O magic number.
    return execFileSync('file', ['-b', file], { encoding: 'utf8' }).startsWith('Mach-O');
  }
  return machOMagic.has(magic);
}

function walk(directory, visitFile, visitDirectory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      walk(path, visitFile, visitDirectory);
      visitDirectory?.(path);
    } else if (entry.isFile() && isMachO(path)) {
      visitFile(path);
    }
  }
}

function signNativeMac(app, identity) {
  const native = join(app, 'Contents', 'Resources', 'native-mac');
  if (!existsSync(native)) return;
  const developerID = identity.startsWith('Developer ID Application:') ? identity : `Developer ID Application: ${identity}`;
  const sign = (path, ...options) => execFileSync('codesign', [
    '--force', '--options', 'runtime', '--timestamp', '--sign', developerID, ...options, path,
  ], { stdio: 'inherit' });
  walk(native, file => sign(file), directory => {
    if (!directory.endsWith('.framework')) return;
    const versions = join(directory, 'Versions');
    if (!existsSync(versions)) {
      sign(directory);
      return;
    }
    for (const version of readdirSync(versions, { withFileTypes: true })) {
      if (version.isDirectory()) sign(directory, '--bundle-version', version.name);
    }
  });
}

function verifyMacRelease(app) {
  const issues = [];
  walk(app, file => {
    const architectures = execFileSync('lipo', ['-archs', file], { encoding: 'utf8' }).trim().split(/\s+/);
    for (const architecture of architectures) {
      const signature = spawnSync('codesign', [
        '--display', '--verbose=4', '--architecture', architecture, file,
      ], { encoding: 'utf8' });
      const detail = signature.stderr || '';
      if (signature.error) throw signature.error;
      if (signature.status !== 0 || !/^Authority=Developer ID Application:/m.test(detail) || !/^Timestamp=.+/m.test(detail)) {
        issues.push(`${relative(app, file)} (${architecture})`);
      }
    }
  });
  if (issues.length) {
    throw new Error(`Mach-O files missing Developer ID signatures or secure timestamps:\n${issues.join('\n')}`);
  }
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
}

module.exports = { signNativeMac, verifyMacRelease };
