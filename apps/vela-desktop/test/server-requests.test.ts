import { expect, test } from 'bun:test';
const { serverRequests } = require('../server-requests');
const origin = 'vela-app://app';
const request = (url: string, init?: RequestInit, initiatorOrigin = origin) =>
  Object.assign(new Request(url, init), { initiatorOrigin });

test('only the bundled app receives the scoped CORS response for a configured origin', async () => {
  const upstream: Array<{ request: Request | string; init: RequestInit }> = [];
  const transport = serverRequests(async (request: Request | string, init: RequestInit) => {
    upstream.push({ request, init });
    return new Response('range', { status: 206, headers: { 'content-range': 'bytes 0-4/10', 'set-cookie': 'unused' } });
  });
  transport.setRegistry(JSON.stringify({ servers: [{ origin: 'http://library.test:8096' }] }));
  const source = 'http://library.test:8096/media';
  const preflight = await transport.respond(request(source, { method: 'OPTIONS', headers: {
    Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'range',
  } }));
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-headers')).toBe('range');
  expect(upstream).toHaveLength(0);

  const media = await transport.respond(request(source, { headers: { Origin: origin, Range: 'bytes=0-4' } }));
  expect(media.status).toBe(206);
  expect(media.headers.get('access-control-allow-origin')).toBe(origin);
  expect(media.headers.get('content-range')).toBe('bytes 0-4/10');
  expect(media.headers.get('set-cookie')).toBeNull();
  expect(await media.text()).toBe('range');
  expect(new Headers(upstream[0]?.init.headers).get('range')).toBe('bytes=0-4');
  expect(upstream[0]?.init.credentials).toBe('omit');

  for (const [address, requestOrigin] of [[source, 'https://other.test'], ['http://library.test:8097/media', origin]]) {
    const unscoped = await transport.respond(request(address!, { headers: { Origin: origin } }, requestOrigin!));
    expect(unscoped.type).toBe('error');
  }
});

test('unconfigured discovery cannot gain a CORS grant for credentialed requests', async () => {
  const transport = serverRequests(async () => new Response('{}'));
  const url = 'http://candidate.test/identity';
  const discover = await transport.respond(request(url, { headers: { Origin: origin, 'X-Plex-Product': 'Vela' } }));
  expect(discover.headers.get('access-control-allow-origin')).toBe(origin);
  for (const candidate of [
    request(url, { headers: { Origin: origin, 'X-Plex-Token': 'test' } }),
    request(url + '?X-Plex-Token=test', { headers: { Origin: origin } }),
  ]) {
    expect((await transport.respond(candidate)).headers.get('access-control-allow-origin')).toBeNull();
  }
});

test('a configured server cannot redirect the scoped transport outside its origin', async () => {
  const calls: string[] = [];
  const transport = serverRequests(async (url: string) => {
    calls.push(url);
    return Response.redirect('https://other.test/media');
  });
  transport.setRegistry(JSON.stringify({ servers: [{ origin: 'https://library.test' }] }));
  const url = 'https://library.test/media';
  const result = await transport.respond(request(url, { headers: { Origin: origin, Authorization: 'Bearer test' } }));
  expect(result.type).toBe('error');
  expect(calls).toEqual([url]);
});

test('the verified Ether exchange grant is exact and consumed by one request', async () => {
  const transport = serverRequests(async () => new Response('{}'));
  const post = (path: string) => transport.respond(request('https://ether.test' + path, { method: 'POST', headers: { Origin: origin } }));
  transport.permitExchange('https://ether.test');
  expect((await post('/vela/v0/auth/plex/profile')).headers.get('access-control-allow-origin')).toBeNull();
  expect((await post('/vela/v0/auth/plex')).headers.get('access-control-allow-origin')).toBe(origin);
  expect((await post('/vela/v0/auth/plex')).headers.get('access-control-allow-origin')).toBeNull();
});

test('unconfigured origins expose only public responses with their own CORS opt-in', async () => {
  let calls = 0;
  const transport = serverRequests(async (_url: string, init: RequestInit) => {
    calls++;
    expect(init.credentials).toBe('omit');
    return new Response('public', { headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  const url = 'https://public.test/catalog';
  expect(await (await transport.respond(request(url))).text()).toBe('public');
  expect((await transport.respond(request(url, { headers: { Authorization: 'Bearer test' } }))).type).toBe('error');
  expect((await transport.respond(new Request(url, { headers: { Origin: origin } }))).type).toBe('error');
  expect(calls).toBe(1);
});

test('unconfigured artwork can load only as an opaque passive resource without cookies', async () => {
  const transport = serverRequests(async (_url: string, init: RequestInit) => {
    expect(new Headers(init.headers).has('cookie')).toBe(false);
    return new Response('image', { headers: { 'set-cookie': 'unused' } });
  });
  const url = 'https://artwork.test/poster';
  const response = await transport.respond(request(url, { headers: {
    'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'image',
  } }));
  expect(await response.text()).toBe('image');
  expect(response.headers.get('access-control-allow-origin')).toBeNull();
  expect(response.headers.get('set-cookie')).toBeNull();
  expect((await transport.respond(request(url, { headers: { 'Sec-Fetch-Mode': 'no-cors' } }))).type).toBe('error');
});
