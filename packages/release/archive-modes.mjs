import { chmodSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function staticMode(directory) {
  return directory ? 0o755 : 0o644;
}

// ZIP and Electron's Linux targets take their modes from the staged files.
export function normalizeStaticTree(directory) {
  chmodSync(directory, staticMode(true));
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) normalizeStaticTree(file);
    else if (entry.isFile()) chmodSync(file, staticMode(false));
    else throw new Error(`Unexpected static package entry: ${file}`);
  }
}

function writeOctal(header, offset, length, value) {
  header.write(value.toString(8).padStart(length - 1, '0') + '\0', offset, length, 'ascii');
}

// Rewrite ustar headers in place. File bodies, paths and timestamps stay intact.
export function normalizeStaticUstar(archive) {
  const blockSize = 512;
  for (let offset = 0; offset + blockSize <= archive.length;) {
    const header = archive.subarray(offset, offset + blockSize);
    if (header.every(byte => byte === 0)) return archive;
    const type = header[156];
    if (header.toString('ascii', 257, 263) !== 'ustar\0' || ![0, 0x30, 0x35].includes(type)) {
      throw new Error('Expected a regular file or directory in the ustar archive');
    }
    const sizeField = header.toString('ascii', 124, 136).replace(/\0/g, '').trim();
    if (!/^[0-7]+$/.test(sizeField)) throw new Error('Invalid ustar entry size');
    const size = Number.parseInt(sizeField, 8);
    offset += blockSize + Math.ceil(size / blockSize) * blockSize;
    if (offset > archive.length) throw new Error('Truncated ustar entry');

    writeOctal(header, 100, 8, staticMode(type === 0x35));
    writeOctal(header, 108, 8, 0);
    writeOctal(header, 116, 8, 0);
    header.fill(0, 265, 329); // Clear the host's owner and group names.
    header.fill(0x20, 148, 156);
    const checksum = header.reduce((sum, byte) => sum + byte, 0);
    writeOctal(header, 148, 7, checksum);
  }
  throw new Error('Missing ustar end marker');
}
