// Without a Developer ID, the macOS app is signed ad hoc so Apple silicon runs it (Gatekeeper still
// asks the viewer to confirm the first open). With VELA_MAC_SIGN_IDENTITY configured, electron-builder signs it.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { signNativeMac } = require('./mac-signing.js');
const { utimesSync, existsSync, readdirSync, statSync, lstatSync, chmodSync, constants: { S_IFMT, S_IFLNK, S_IFDIR } } = require('node:fs');

function effectiveTransportSecurity(settings) {
  if (settings.NSAllowsArbitraryLoads !== true) return settings;
  const policy = { ...settings };
  // Electron's inherited NSAllowsLocalNetworking and the other fine-grained keys
  // override NSAllowsArbitraryLoads by their presence, even when set to false.
  // Vela accepts user-configured HTTP servers, including fully qualified names.
  delete policy.NSAllowsLocalNetworking;
  delete policy.NSAllowsArbitraryLoadsForMedia;
  delete policy.NSAllowsArbitraryLoadsInWebContent;
  return policy;
}

function configureTransportSecurity(plist) {
  const settings = JSON.parse(execFileSync('plutil', [
    '-extract', 'NSAppTransportSecurity', 'json', '-o', '-', plist,
  ], { encoding: 'utf8' }));
  execFileSync('plutil', [
    '-replace', 'NSAppTransportSecurity', '-json',
    JSON.stringify(effectiveTransportSecurity(settings)), plist,
  ]);
}

function makeWritable(directory) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) makeWritable(file);
    else if (entry.isFile()) chmodSync(file, statSync(file).mode | 0o200);
  }
}

/** Every account on the computer must be able to open an installed app, whatever umask it was built
 * under: /opt/Vela belongs to root, and a Mac app is often installed by one user for the others. */
function makeReadable(entry) {
  const { mode } = lstatSync(entry);
  if ((mode & S_IFMT) === S_IFLNK) return;
  if ((mode & S_IFMT) !== S_IFDIR) { chmodSync(entry, mode | 0o444 | (mode & 0o100 ? 0o111 : 0)); return; }
  chmodSync(entry, mode | 0o755);
  for (const name of readdirSync(entry)) makeReadable(path.join(entry, name));
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName === 'linux') makeReadable(context.appOutDir);
  if (context.electronPlatformName !== 'darwin') return;
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  configureTransportSecurity(path.join(app, 'Contents', 'Info.plist'));
  // SwiftPM binary frameworks are read-only. Only mutate the packaged copy so
  // codesign can replace their upstream signatures with Vela's identity.
  makeWritable(path.join(app, 'Contents', 'Resources', 'native-mac'));
  makeReadable(app);
  if (process.env.VELA_MAC_SIGN_IDENTITY) {
    signNativeMac(app, process.env.VELA_MAC_SIGN_IDENTITY);
  } else {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  }
  // electron-builder caches ZIPs using this directory's mtime, not nested app files.
  // Rebuilding the same version must archive the newly signed app.
  const now = new Date();
  utimesSync(context.appOutDir, now, now);
};
exports.configureTransportSecurity = configureTransportSecurity;
exports.effectiveTransportSecurity = effectiveTransportSecurity;
exports.makeReadable = makeReadable;
