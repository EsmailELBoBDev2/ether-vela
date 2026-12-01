import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import { TurboModuleRegistry } from 'react-native';
import type { SecretStore } from '@vela/core';
import { createSecretVault, type NativeVelaKeystore, type SecretVaultBackend } from './secret-vault';

// The shared preferences port is synchronous. Load the snapshot before mounting Vela.
const values = new Map<string, string>();
const prefix = 'vela.preference.';

export async function loadPreferences(defaultSkin?: string) {
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix));
  for (const [key, value] of keys.length ? await AsyncStorage.multiGet(keys) : []) {
    if (value !== null) values.set(key.slice(prefix.length), value);
  }
  if (defaultSkin && !values.has('skin')) values.set('skin', defaultSkin);
}

export const preferences: SecretStore = {
  get: key => values.get(key) ?? null,
  set(key, value) {
    values.set(key, value);
    void AsyncStorage.setItem(prefix + key, value).catch(() => console.warn('Vela Vega could not save a preference'));
  },
};

function resolveNativeKeystore(): NativeVelaKeystore | null {
  try {
    return (TurboModuleRegistry.get('VelaKeystore') as NativeVelaKeystore | null) ?? null;
  } catch {
    return null;
  }
}

const vault = createSecretVault(AsyncStorage, resolveNativeKeystore());

export async function loadSecrets(): Promise<SecretVaultBackend> {
  const native = resolveNativeKeystore();
  const backend = await vault.load();
  const diagnostics = native?.getDiagnostics?.();
  console.info('Vela Vega secret store initialized', JSON.stringify({
    backend,
    ...(diagnostics ? { native: diagnostics } : {}),
  }));
  return backend;
}

export function secretStoreBackend(): SecretVaultBackend {
  return vault.backend();
}

export const secrets: SecretStore = vault.store;
