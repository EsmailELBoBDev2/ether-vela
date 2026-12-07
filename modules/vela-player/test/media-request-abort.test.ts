import { expect, spyOn, test } from 'bun:test';

const load = (path: string) => import(path);
import { MediaReadError } from '../web/engine/read-retry';

const { authorizedMediaFetch } = await load('../web/engine/media-auth');

test('scoped media fetch keeps request abort classification without exposing its reason', async () => {
  const origin = 'https://media.example.test';
  const auth = { handle: 'media', origin, pathPrefix: '/', headers: {} };
  const url = origin + '/manifest.m3u8';
  const lifetime = new AbortController();
  const read = authorizedMediaFetch(auth, lifetime.signal);
  // Fetch implementations can reject with a generic error when their signal aborts.
  const rejectFetch = Object.assign(async () => {
    throw new DOMException('Fetch was interrupted', 'AbortError');
  }, { preconnect: globalThis.fetch.preconnect });
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(rejectFetch);
  try {
    const privateMessage = 'https://example.test/private?ticket=secret';
    await expect(read(url, { signal: AbortSignal.abort(new DOMException(privateMessage, 'TimeoutError')) }))
      .rejects.toMatchObject({ name: 'TimeoutError', message: 'Media request timed out' });
    await expect(read(url, { signal: AbortSignal.abort(new TypeError(privateMessage)) }))
      .rejects.toMatchObject({ name: 'TypeError', message: 'Media request interrupted' });
    await expect(read(url, { signal: AbortSignal.abort(new MediaReadError(privateMessage)) }))
      .rejects.toMatchObject({ kind: 'network', message: 'Media request interrupted' });
    await expect(read(url, { signal: AbortSignal.abort() }))
      .rejects.toMatchObject({ name: 'AbortError', message: 'Media request aborted' });

    lifetime.abort(privateMessage);
    await expect(read(url)).rejects.toMatchObject({ name: 'AbortError', message: 'Media authorization retired' });
  } finally {
    fetch.mockRestore();
  }
});

test('scoped media fetch reports a network failure without exposing transport details', async () => {
  const origin = 'https://media.example.test';
  const read = authorizedMediaFetch({ handle: 'media', origin, pathPrefix: '/', headers: {} });
  const rejectFetch = Object.assign(async () => {
    throw new TypeError('Failed to fetch https://example.test/private?ticket=secret');
  }, { preconnect: globalThis.fetch.preconnect });
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(rejectFetch);
  try {
    await expect(read(origin + '/manifest.m3u8'))
      .rejects.toMatchObject({ kind: 'network', message: 'Media request failed' });
  } finally {
    fetch.mockRestore();
  }
});
