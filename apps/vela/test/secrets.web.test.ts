import { expect, test } from 'bun:test';
import { webSecrets, type DesktopSecrets } from '../src/data/secrets.web';

function fixture(entries: Record<string, string>) {
  const legacy = new Map(Object.entries(entries));
  const protectedValues = new Map<string, string>();
  const storage: Storage = {
    get length() { return legacy.size; },
    key: index => [...legacy.keys()][index] ?? null,
    getItem: key => legacy.get(key) ?? null,
    setItem: (key, value) => { legacy.set(key, value); },
    removeItem: key => { legacy.delete(key); },
    clear: () => legacy.clear(),
  };
  const bridge: DesktopSecrets = {
    version: 1,
    get: key => protectedValues.get(key) ?? null,
    set: (key, value) => { protectedValues.set(key, value); },
  };
  return { legacy, protectedValues, storage, bridge };
}

test('browser secrets retain origin storage behavior', () => {
  const { storage } = fixture({});
  const secrets = webSecrets(() => storage, () => undefined);
  expect(secrets.canStore).toBeUndefined();
  expect(secrets.get('vela.session')).toBeNull();
  secrets.set('vela.session', 'browser');
  expect(storage.getItem('vela.session')).toBe('browser');
});

test('desktop migrates current and inactive secrets and preserves protected values', () => {
  const { storage, bridge, legacy, protectedValues } = fixture({
    'vela.session': 'stale',
    'vela.viewer-session.server.account.profile': 'inactive',
    'vela.plex-accounts': 'plex',
    'vela.theme': 'dark',
  });
  bridge.set('vela.session', '');
  const secrets = webSecrets(() => storage, () => bridge);
  expect(secrets.get('vela.session')).toBe('');
  expect(protectedValues.get('vela.viewer-session.server.account.profile')).toBe('inactive');
  expect(protectedValues.get('vela.plex-accounts')).toBe('plex');
  expect([...legacy]).toEqual([['vela.theme', 'dark']]);
  secrets.set('vela.session', 'new');
  expect(bridge.get('vela.session')).toBe('new');
  expect(storage.getItem('vela.session')).toBeNull();
});

test('failed migration keeps the original and retries on the next access', () => {
  const { storage, bridge } = fixture({ 'vela.session': 'legacy' });
  const save = bridge.set;
  bridge.set = () => { throw new Error('storage unavailable'); };
  const secrets = webSecrets(() => storage, () => bridge);
  expect(() => secrets.get('vela.session')).toThrow('storage unavailable');
  expect(storage.getItem('vela.session')).toBe('legacy');
  bridge.set = save;
  expect(secrets.get('vela.session')).toBe('legacy');
  expect(storage.getItem('vela.session')).toBeNull();
});

test('a locked host advertises its fact without reading or migrating origin storage', () => {
  const { storage, bridge, protectedValues } = fixture({ 'vela.session': 'legacy' });
  const locked: DesktopSecrets = {
    version: 1,
    canStore: false,
    get: () => { throw new Error('protected storage unavailable'); },
    set: () => { throw new Error('protected storage unavailable'); },
  };
  let active = locked;
  const secrets = webSecrets(() => storage, () => active);
  expect(secrets.canStore).toBe(false);
  expect(() => secrets.get('vela.session')).toThrow('protected storage unavailable');
  expect(storage.getItem('vela.session')).toBe('legacy');
  expect(protectedValues.size).toBe(0);
  active = { ...bridge, canStore: true };
  expect(secrets.canStore).toBe(true);
  expect(secrets.get('vela.session')).toBe('legacy');
  expect(storage.getItem('vela.session')).toBeNull();
});
