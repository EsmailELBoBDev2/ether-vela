import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';

test('service worker rejects and logs a digest mismatch without caching the bytes', async () => {
  const url = 'https://vela.test/vela/asset.js';
  const entries = new Map<string, Response>();
  const logs: unknown[][] = [];
  let handleFetch!: (event: { request: Request; respondWith: (response: Promise<Response>) => void }) => void;
  let body = 'unexpected bytes';
  let requests = 0;
  runInNewContext(readFileSync(new URL('../sw.js', import.meta.url), 'utf8'), {
    __VELA_SHELL__: {
      version: '1', digest: 'test', files: [], routes: [],
      staticFiles: [{ url, sha256: createHash('sha256').update('release bytes').digest('hex') }],
    },
    self: {
      location: new URL(url),
      addEventListener: (event: string, handler: typeof handleFetch) => { if (event === 'fetch') handleFetch = handler; },
    },
    URL, Response, crypto,
    console: { error: (...args: unknown[]) => logs.push(args) },
    caches: { open: async () => ({
      match: (request: Request) => entries.get(request.url)?.clone(),
      put: (request: Request, response: Response) => entries.set(request.url, response),
    }) },
    fetch: () => { requests++; return new Response(body); },
  });
  const fetchAsset = () => new Promise<Response>(resolve => handleFetch({ request: new Request(url), respondWith: resolve }));
  expect((await fetchAsset()).type).toBe('error');
  expect(entries.size).toBe(0);
  expect(logs[0]?.[0]).toBe('Vela rejected a release asset with a digest mismatch');

  body = 'release bytes';
  expect(await (await fetchAsset()).text()).toBe('release bytes');
  body = 'unexpected bytes again';
  expect(await (await fetchAsset()).text()).toBe('release bytes');
  expect(requests).toBe(2);
});
