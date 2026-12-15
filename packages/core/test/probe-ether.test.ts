import { afterEach, expect, test } from 'bun:test';
import { probeEther, probeServer } from '../src/adapter/probe';
import { device, restoreFetch, routeFetch } from './helpers';

afterEach(restoreFetch);

const origin = 'https://media.example:8096';
const publicInfo = { Id: 'compat-id', Version: '10.10', ProductName: 'Jellyfin', ServerName: 'Media' };

test('an Ether response at the origin wins over Jellyfin at a base path', async () => {
  const seen = routeFetch({
    'GET /somepath/System/Info/Public': publicInfo,
    'GET /vela/v0/capabilities': { protocolVersion: 0, server: { name: 'Ether', version: '1.0' } },
  });
  const found = { state: 'found', kind: 'ether', name: 'Ether', version: '1.0', url: origin } as const;
  expect(await probeServer(`${origin}/somepath`, device, false, true)).toEqual(found);
  expect(await probeServer(`${origin}/somepath`, device, false)).toEqual({ ...found, state: 'unsupported' });
  const capabilityCalls = seen.filter(call => call.url.pathname.includes('/capabilities'));
  expect(capabilityCalls.map(call => call.url.href)).toEqual(Array(2).fill(`${origin}/vela/v0/capabilities`));
  expect(capabilityCalls.every(call => !call.headers.has('Authorization') && !call.headers.has('X-Emby-Token'))).toBe(true);
});

test('a capabilities 404 leaves Jellyfin at its typed base path', async () => {
  routeFetch({ 'GET /somepath/System/Info/Public': publicInfo });
  expect(await probeServer(`${origin}/somepath`, device, false, true)).toEqual({
    state: 'found', kind: 'jellyfin', name: 'Media', version: '10.10', url: `${origin}/somepath`,
  });
});

test('a non-object server is not an Ether capability response', async () => {
  routeFetch({
    'GET /somepath/System/Info/Public': publicInfo,
    'GET /vela/v0/capabilities': { protocolVersion: 0, server: ['Ether'] },
  });
  expect((await probeServer(`${origin}/somepath`, device, false, true)).kind).toBe('jellyfin');
});

test('detects only a public Vela JSON capabilities response', async () => {
  let mode = 'ok';
  const server = Bun.serve({ port: 0, async fetch() {
    if (mode === 'slow') { await Bun.sleep(100); return new Response('late'); }
    if (mode === 'html') return new Response('<html>login</html>', { status: 401, headers: { 'content-type': 'text/html' } });
    if (mode === 'missing') return new Response('', { status: 404 });
    if (mode === 'bad') return new Response('{', { headers: { 'content-type': 'application/json' } });
    return Response.json({ protocolVersion: 0, server: { id: 'a', name: 'Ether' }, features: {} });
  } });
  try {
    const origin = `http://127.0.0.1:${server.port}`;
    expect(await probeEther(origin)).toEqual({ origin, id: 'a', name: 'Ether', plexAccountSignIn: false });
    for (mode of ['html', 'missing', 'bad', 'slow']) expect(await probeEther(origin, 10)).toBeNull();
  } finally { server.stop(true); }
});
