import { afterEach, expect, test } from 'bun:test';
import { capabilitiesOf } from '../src/adapter/advertise';
import { EtherAdapter } from '../src/adapter/ether';
import { DiagnosticRing, diagnosticBytes, diagnosticOffer, fitDiagnosticReport, redactDiagnosticText, type DiagnosticHostFacts } from '../src/diagnostics';
import { Diagnostics } from '../src/store/diagnostics';
import type { Session } from '../src/store/session';
import type { ClientDiagnosticsFeature, DiagnosticReport } from '../src/wire';
import { FakeCredentials, restoreFetch, routeFetch } from './helpers';

afterEach(restoreFetch);

const host: DiagnosticHostFacts = {
  app: { version: '1.2', build: '15', platform: 'android-tv' },
  device: { manufacturer: 'Xiaomi', model: 'Mi Box', os: 'Android', display: { width: 1920, height: 1080 } },
  decoders: [{ mime: 'video/hevc', name: 'hardware-hevc', hardware: true, profiles: ['HEVCProfileMain10'] }],
  audio: { passthrough: ['eac3'], channels: 6 },
};

test('redacts origins, query strings, tokens, headers and labelled release metadata', () => {
  const text = redactDiagnosticText([
    'https://user:password@media.example/video/stream.m3u8?anything=query-secret#fragment-only',
    '//hashed.plex.direct:32400/library/123?X-Plex-Token=plex-secret',
    '/media/index?relative-secret',
    'Bare host 10-0-0-1.hash.plex.direct',
    'Authorization: Bearer bearer-secret',
    '"Cookie": "foo=cookie-secret"',
    'X-Emby-Authorization: MediaBrowser Token="emby-secret"',
    'accessToken=access-secret',
    'refresh_token=refresh-secret',
    'Provider name: provider-secret',
    'release_title=release-secret',
    'release origin: indexer-secret',
    'source type: usenet',
    'magnet:?xt=urn:btih:private-hash',
  ].join('\n'));
  expect(text).toContain('/video/stream.m3u8');
  expect(text).toContain('/library/123');
  expect(text).toContain('/media/index');
  expect(text).toContain('source type: usenet');
  expect(text).not.toMatch(/secret|media\.example|plex\.direct|fragment-only|private-hash|user:password/);
});

test('keeps the latest 500 log lines and 10 playback failures or recoveries', () => {
  const ring = new DiagnosticRing();
  for (let index = 0; index < 510; index++) {
    ring.log('warn', 'playback', String(index));
    ring.playback({ phase: index % 2 ? 'failed' : 'recovering', sessionId: String(index) });
  }
  const report = ring.report(host, 'cinematic', 'playback');
  expect(report.log).toHaveLength(500);
  expect(report.log[0]?.message).toBe('10');
  expect(report.log.at(-1)?.message).toBe('509');
  expect(report.playback).toHaveLength(10);
  expect(report.playback[0]?.sessionId).toBe('500');
  expect(report.playback.at(-1)?.sessionId).toBe('509');
  ring.clear();
  expect(ring.report(host, 'cinematic', 'playback')).toMatchObject({ log: [], playback: [] });
  expect(report.log).toHaveLength(500);
});

test('fits the UTF-8 byte limit by dropping the oldest logs first', () => {
  const ring = new DiagnosticRing();
  ring.log('warn', 'player', 'पहला'.repeat(30));
  ring.log('warn', 'player', '🎬 latest');
  ring.playback({ phase: 'failed' });
  const report = ring.report(host, 'cinematic', 'playback');
  const expected = { ...report, log: report.log.slice(1) };
  const limit = new TextEncoder().encode(JSON.stringify(expected)).length;
  expect(diagnosticBytes(expected)).toBe(limit);
  expect(fitDiagnosticReport(report, limit)).toEqual(expected);
  expect(fitDiagnosticReport(report, limit - 1)).toEqual({ ...expected, log: [] });
  expect(report.log).toHaveLength(2);
  expect(() => fitDiagnosticReport(report, 10)).toThrow();
});

test('assembles host facts and sanitizes a bounded note and recovery snapshot', () => {
  const ring = new DiagnosticRing();
  ring.playback({
    phase: 'recovering',
    error: { class: 'network', message: 'https://plex.direct/stream?token=private' },
    readyState: 2,
    renditions: { current: null, lastAbrChoice: null, lastAppended: null, videoWidth: 1920, videoHeight: 1080, currentTime: 2, buffered: [{ start: 0, end: 5 }] },
  });
  const report = ring.report(host, 'cinematic', 'picture', ' https://example.test/stream?token=note-secret\n' + 'a'.repeat(600));
  expect(report).toMatchObject({
    generation: 1,
    category: 'picture',
    ...host,
    app: { ...host.app, skin: 'cinematic' },
    playback: [{ readyState: 2, error: { class: 'network', message: '/stream' }, renditions: { buffered: [{ start: 0, end: 5 }] } }],
  });
  expect(report.note?.startsWith('/stream\n')).toBe(true);
  expect(report.note?.length).toBeLessThanOrEqual(500);
  expect(JSON.stringify(report)).not.toMatch(/note-secret|token=|plex\.direct/);
  expect(ring.report(host, 'cinematic', 'playback', '   ').note).toBeUndefined();
});

test('offers reporting only on an Ether server that explicitly enables it', () => {
  const feature = { available: true, maxBytes: 262144, minIntervalSeconds: 60 };
  expect(diagnosticOffer('ether', feature)).toEqual(feature);
  expect(diagnosticOffer('ether')).toBeUndefined();
  expect(diagnosticOffer('ether', { available: false })).toBeUndefined();
  expect(diagnosticOffer('plex', feature)).toBeUndefined();
});

test('the normal capability read preserves the diagnostics policy from Ether', async () => {
  const feature = { available: true, maxBytes: 262144, minIntervalSeconds: 60 };
  routeFetch({ 'GET /vela/v0/capabilities': { features: { clientDiagnostics: feature } } });
  const adapter = new EtherAdapter('https://own-ether.example', new FakeCredentials(), 'device');
  expect((await capabilitiesOf(adapter)).features.clientDiagnostics).toEqual(feature);
});

function diagnostics(feature?: ClientDiagnosticsFeature) {
  const adapter = new EtherAdapter('https://own-ether.example', new FakeCredentials(), 'device');
  const session = {
    epoch: 1,
    features: { clientDiagnostics: feature },
    ready: async () => ({ adapter, record: { id: 'own-ether', kind: 'ether' } }),
    onReset: () => () => {},
    onForget: () => () => {},
  } as unknown as Session;
  return new Diagnostics(session);
}

const receipt = { reportId: 'VD-3A7X', receivedAt: '2026-12-18T12:00:00Z' };

test('sends an authenticated report to the selected server, trims and retries one 413, then applies cooldown', async () => {
  let calls = 0;
  const seen = routeFetch({
    'POST /vela/v0/diagnostics': () => ++calls === 1 ? new Response(null, { status: 413 }) : Response.json(receipt, { status: 201 }),
  });
  const sender = diagnostics({ available: true, minIntervalSeconds: 60 });
  for (let index = 0; index < 10; index++) sender.ring.log('warn', 'playback', `${index} ${'some details '.repeat(30)}`);
  const send = () => sender.send('own-ether', async () => host, 'cinematic', 'library', 'After opening a library');
  expect(await send()).toEqual(receipt);
  expect(seen).toHaveLength(2);
  expect(seen[0]?.url.origin).toBe('https://own-ether.example');
  expect(seen[0]?.headers.get('Authorization')).toBe('Bearer token-1');
  const [first, second] = seen.map(request => request.body as DiagnosticReport);
  expect(second?.log.length).toBeLessThan(first!.log.length);
  expect(second?.log.at(-1)).toEqual(first?.log.at(-1));
  expect(second?.category).toBe('library');
  expect(second?.note).toBe('After opening a library');
  expect(sender.retryAt('own-ether')).toBeGreaterThan(Date.now() + 59_000);
  await expect(send()).rejects.toThrow('cooldown');
  expect(seen).toHaveLength(2);
});

test('uses Retry-After from a 429 and rejects absent offers before upload', async () => {
  const retryAfter = new Date(Date.now() + 40_000).toUTCString();
  const seen = routeFetch({
    'POST /vela/v0/diagnostics': new Response(null, { status: 429, headers: { 'Retry-After': retryAfter } }),
  });
  const sender = diagnostics({ available: true, minIntervalSeconds: 60 });
  await expect(sender.send('own-ether', async () => host, 'cinematic', 'other', '')).rejects.toHaveProperty('status', 429);
  expect(sender.retryAt('own-ether')).toBe(Date.parse(retryAfter));
  await expect(diagnostics().send('own-ether', async () => host, 'cinematic', 'other', '')).rejects.toThrow('unavailable');
  await expect(sender.send('another-server', async () => host, 'cinematic', 'other', '')).rejects.toThrow('unavailable');
  expect(seen).toHaveLength(1);
});

test('stops after a second size refusal', async () => {
  const seen = routeFetch({ 'POST /vela/v0/diagnostics': () => new Response(null, { status: 413 }) });
  const sender = diagnostics({ available: true });
  sender.ring.log('warn', 'player', 'details '.repeat(500));
  await expect(sender.send('own-ether', async () => host, 'cinematic', 'other', '')).rejects.toHaveProperty('status', 413);
  expect(seen).toHaveLength(2);
});
