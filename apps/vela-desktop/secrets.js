'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

// One atomic ciphertext replacement per key, shared by all windows in this app instance.
function protectedSecrets(userData, safeStorage) {
  const root = path.join(userData, 'protected-secrets');
  function file(key) {
    if (typeof key !== 'string' || !/^vela\.[\w.-]{1,512}$/.test(key)) throw new Error('Invalid secret key');
    return path.join(root, createHash('sha256').update(key).digest('hex'));
  }
  function canStore() {
    try {
      return safeStorage.isEncryptionAvailable() && safeStorage.getSelectedStorageBackend?.() !== 'basic_text';
    } catch { return false; }
  }
  function requireEncryption() {
    if (!canStore()) throw new Error('OS credential storage is unavailable');
  }
  return {
    canStore,
    get(key) {
      const target = file(key);
      let bytes;
      try { bytes = fs.readFileSync(target); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
      requireEncryption();
      return safeStorage.decryptString(bytes);
    },
    set(key, value) {
      const target = file(key);
      if (typeof value !== 'string') throw new Error('Invalid secret value');
      requireEncryption();
      const bytes = safeStorage.encryptString(value);
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      const temporary = path.join(root, randomUUID());
      try {
        fs.writeFileSync(temporary, bytes, { mode: 0o600, flag: 'wx' });
        fs.renameSync(temporary, target);
      } finally {
        fs.rmSync(temporary, { force: true });
      }
    },
  };
}

// The renderer's synchronous secrets request: Electron sends the first value assigned to
// returnValue, so the whole reply is decided here and assigned once by the caller.
function secretsReply(trusted, secrets, method, key, value) {
  if (!trusted) return { ok: false };
  try {
    if (method === 'get') return { ok: true, value: secrets.get(key) };
    if (method === 'set') { secrets.set(key, value); return { ok: true }; }
  } catch { /* Keep secret values and storage errors out of IPC and logs. */ }
  return { ok: false };
}

module.exports = { protectedSecrets, secretsReply };
