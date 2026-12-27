import type { SecretStore } from '@vela/core';

/** Synchronous desktop contract. Both operations throw on host storage failure. */
export interface DesktopSecrets extends SecretStore {
  version: 1;
}

const fixedKeys = new Set(['vela.device', 'vela.session', 'vela.servers', 'vela.server-sessions', 'vela.plex-accounts']);
const viewerKey = /^vela\.viewer-(?:account|roster|session)\./;

export function webSecrets(storage: () => Storage, host: () => DesktopSecrets | undefined): SecretStore {
  let migrated: DesktopSecrets | undefined;

  function store(): SecretStore {
    const bridge = host();
    if (bridge?.version !== 1) return {
      get: key => storage().getItem(key),
      set: (key, value) => storage().setItem(key, value),
    };

    // A locked host still owns the credentials. Leave migration for a launch that can protect them.
    if (bridge.canStore === false) return bridge;
    if (migrated !== bridge) {
      const legacy = storage();
      const keys = Array.from({ length: legacy.length }, (_, index) => legacy.key(index));
      for (const key of keys) {
        if (key === null || (!fixedKeys.has(key) && !viewerKey.test(key))) continue;
        const value = legacy.getItem(key);
        if (value === null) continue;
        if (bridge.get(key) === null) bridge.set(key, value);
        legacy.removeItem(key);
      }
      migrated = bridge;
    }
    return bridge;
  }

  return {
    get canStore() {
      const bridge = host();
      return bridge?.version === 1 ? bridge.canStore : undefined;
    },
    get: key => store().get(key),
    set: (key, value) => store().set(key, value),
  };
}

export const secrets = webSecrets(
  () => localStorage,
  () => (globalThis as typeof globalThis & { __VELA_SECRETS__?: DesktopSecrets }).__VELA_SECRETS__,
);
