import { expect, test } from 'bun:test';
import { setBrokerOrigin } from '../src/vega/media-access';

test('Vega Shaka aborts a lost generation once and keeps other players scoped to their own requests', async () => {
  const load = (path: string) => import(path);
  const { installMediaSchemes, originalLostRequestFilter } = await load('../src/vega/shaka');
  class MediaError extends Error {
    static Severity = { CRITICAL: 2, RECOVERABLE: 1 };
    static Category = { NETWORK: 1 };
    static Code = { BAD_HTTP_STATUS: 1001, OPERATION_ABORTED: 7001 };
    constructor(readonly severity: number, readonly category: number, readonly code: number) { super(); }
  }
  class Operation {
    constructor(readonly promise: Promise<unknown>, readonly abort: () => Promise<void>) {}
  }
  type Request = { method: string; headers: Record<string, string> };
  let scheme!: (url: string, request: Request, type: number, progress: () => void) => Operation;
  installMediaSchemes({
    util: { Error: MediaError, AbortableOperation: Operation },
    net: { NetworkingEngine: {
      RequestType: { SEGMENT: 1 }, PluginPriority: { APPLICATION: 3 },
      unregisterScheme() {}, registerScheme(_name: string, next: typeof scheme) { scheme = next; },
    } },
  });
  const savedFetch = globalThis.fetch;
  const origin = 'https://media.example.test';
  setBrokerOrigin(origin);
  const reads: string[] = [];
  globalThis.fetch = Object.assign(async (url: string) => {
    reads.push(url);
    return new Response(null, {
      status: 409, headers: url.endsWith('ordinary.m3u8') ? {} : { 'X-Ether-Playback-Error': 'original_lost' },
    });
  }, { preconnect: savedFetch.preconnect }) as typeof fetch;
  try {
    const refreshed: number[] = [];
    const filter = originalLostRequestFilter(() => refreshed.push(7));
    const nextFilter = originalLostRequestFilter(() => refreshed.push(8));
    const send = (path: string, type: number, bind = filter) => {
      const request = { method: 'GET', headers: {} };
      bind(type, request);
      return scheme(origin + '/sessions/media/' + path, request, type, () => {}).promise;
    };
    await expect(send('ordinary.m3u8', 0)).rejects.toHaveProperty('code', 1001);
    const results = await Promise.allSettled([send('init.mp4', 1), send('segment.m4s', 1)]);
    for (const result of results) expect(result).toMatchObject({ status: 'rejected', reason: { code: 7001 } });
    await expect(send('index.m3u8', 0)).rejects.toHaveProperty('code', 7001);
    expect(reads).toHaveLength(3);
    expect(refreshed).toEqual([7]);
    await expect(send('index.m3u8', 0, nextFilter)).rejects.toHaveProperty('code', 7001);
    expect(refreshed).toEqual([7, 8]);
  } finally {
    globalThis.fetch = savedFetch;
    setBrokerOrigin('');
  }
});
