import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../MainWindow.cs', import.meta.url), 'utf8');
const bridgeScript = source.match(/private const string SecretsBridge = """\n([\s\S]*?)\n\s*""";/)![1];

function page({ origin = 'http://vela.localhost', top = true } = {}) {
  const entries = new Map<string, string>();
  const failure = new Error('host storage unavailable');
  const vault = {
    Get: (key: string) => JSON.stringify(entries.get(key) ?? null),
    Set: (key: string, value: string) => {
      if (key === 'unavailable') throw failure;
      entries.set(key, value);
    },
  };
  const window: any = { chrome: { webview: { hostObjects: { sync: { velaSecrets: vault } } } } };
  window.top = top ? window : {};
  runInNewContext(bridgeScript, { window, location: { origin } });
  return { bridge: window.__VELA_SECRETS__, failure };
}

test('Windows v1 secret bridge reads, writes and preserves explicit clears synchronously', () => {
  const { bridge } = page();
  expect(bridge.version).toBe(1);
  expect(bridge.get('vela.session')).toBeNull();
  expect(bridge.set('vela.session', 'fictional-token')).toBeUndefined();
  expect(bridge.get('vela.session')).toBe('fictional-token');
  bridge.set('vela.session', '');
  expect(bridge.get('vela.session')).toBe('');
});

test('Windows secret bridge propagates failures and is absent in foreign pages and subframes', () => {
  const { bridge, failure } = page();
  expect(() => bridge.set('unavailable', 'fictional-token')).toThrow(failure);
  expect(page({ origin: 'https://server.example.test' }).bridge).toBeUndefined();
  expect(page({ top: false }).bridge).toBeUndefined();
});
