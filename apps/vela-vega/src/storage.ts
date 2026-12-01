import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import type { SecretStore } from '@vela/core';

// The shared preferences port is synchronous. Load the snapshot before mounting Vela.
const values = new Map<string, string>();
const prefix = 'vela.preference.';
export async function loadPreferences(labSkin?: string) {
  const keys = (await AsyncStorage.getAllKeys()).filter(key => key.startsWith(prefix));
  for (const [key, value] of keys.length ? await AsyncStorage.multiGet(keys) : []) {
    if (value !== null) values.set(key.slice(prefix.length), value);
  }
  if (labSkin && !values.has('skin')) values.set('skin', labSkin);
}
export const preferences: SecretStore = {
  get: key => values.get(key) ?? null,
  set(key, value) {
    values.set(key, value);
    void AsyncStorage.setItem(prefix + key, value).catch(() => console.warn('Vela Vega could not save a preference'));
  },
};

// Keep tokens in memory while this host has no verified device-backed secret store.
const session = new Map<string, string>();
export const secrets: SecretStore = {
  get: key => session.get(key) ?? null,
  set: (key, value) => { session.set(key, value); },
};
