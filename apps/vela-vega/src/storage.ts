import { documentDirectory } from '@amazon-devices/expo-file-system';
import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import { TurboModuleRegistry as KeplerTurboModuleRegistry } from '@amazon-devices/keplerscript-turbomodule-api';
import { TurboModuleRegistry as RNTurboModuleRegistry } from 'react-native';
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
    const viaKepler = KeplerTurboModuleRegistry?.get?.('VelaKeystore') as NativeVelaKeystore | null | undefined;
    if (viaKepler) return viaKepler;
  } catch {
    // Try fallback lookups below.
  }
  try {
    const proxy = (globalThis as { __turboModuleProxy?: (name: string) => unknown }).__turboModuleProxy;
    const viaProxy = typeof proxy === 'function' ? (proxy('VelaKeystore') as NativeVelaKeystore | null) : null;
    if (viaProxy) return viaProxy;
  } catch {
    // Try RN registry fallback below.
  }
  try {
    return (RNTurboModuleRegistry?.get?.('VelaKeystore') as NativeVelaKeystore | null) ?? null;
  } catch {
    return null;
  }
}

const vault = createSecretVault(AsyncStorage, resolveNativeKeystore, {
  // Vega's app-private persistent data directory (used only by the software-only
  // fallback when Vega OS does not expose a hardware-backed private keystore to 3P apps).
  dataDirectory: () => documentDirectory,
});

export async function loadSecrets(): Promise<SecretVaultBackend> {
  const native = resolveNativeKeystore();
  const backend = await vault.load();
  const diagnostics = native?.getDiagnostics?.();
  const summary = JSON.stringify({
    backend,
    hardwareBacked: backend === 'tee',
    nativePresent: Boolean(native),
    ...(diagnostics ? { native: diagnostics } : {}),
  });
  if (backend === 'memory-only') {
    console.warn('Vela Vega secret store running memory-only', summary);
  } else {
    console.info('Vela Vega secret store initialized', summary);
  }
  return backend;
}

export function secretStoreBackend(): SecretVaultBackend {
  return vault.backend();
}

export const secrets: SecretStore = vault.store;
