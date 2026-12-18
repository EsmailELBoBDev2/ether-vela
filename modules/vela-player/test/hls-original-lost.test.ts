import { expect, test } from 'bun:test';
import { createHostContext } from '../web/engine/host/context';
import { refreshLostOriginal } from '../web/engine/host/original-refresh';
import type { EngineEvent } from '../web/engine/model';
import { isOriginalLostError } from '../web/engine/original-lost';
import { SegmentPipeline } from '../web/engine/pipeline';

const origin = 'https://media.example.test';
const lost = () => new Response(null, {
  status: 409, headers: { 'X-Ether-Playback-Error': 'original_lost' },
});

test.each(['index.m3u8', 'init.mp4', 'segment.m4s'])('MSE %s 409 refreshes once and aborts without a fault', async path => {
  const events: EngineEvent[] = [];
  const fakeVideo = {
    buffered: { length: 0 }, currentTime: 43, readyState: 3,
    pause() {}, removeAttribute() {}, load() { fakeVideo.readyState = 0; },
  };
  const video = fakeVideo as unknown as HTMLVideoElement;
  const host = createHostContext(video, event => events.push(event), undefined, false, undefined, {} as never);
  clearInterval(host.lifecycle.timer);
  host.session.current = { id: 'title', mediaId: 'movie', edition: '', sources: [], audioTracks: [], subtitleTracks: [] };
  host.media.backend = 'mse';
  const token = host.session.controller.start('title', 7);
  let reads = 0;
  const pipeline = host.media.pipeline = new SegmentPipeline(video, () => {}, () => {},
    async () => { reads++; return lost(); }, undefined, () => refreshLostOriginal(host, token));

  // Exercise the producer's retrying read, including two requests already in flight.
  const read = () => pipeline['bytes'](origin + '/' + path, token.signal);
  const results = await Promise.allSettled([read(), read()]);
  for (const result of results) expect(result).toMatchObject({ status: 'rejected', reason: { name: 'AbortError' } });
  await expect(read()).rejects.toHaveProperty('name', 'AbortError');
  expect(reads).toBe(2);
  expect(pipeline.networkRetries).toBe(0);
  expect(events.filter(event => event.type !== 'snapshot')).toEqual([{
    type: 'session-refresh', sessionId: 'title', reason: 'original_lost', positionSeconds: 43, sourceGeneration: 7,
  }]);
  expect(host.playback.failure).toBeNull();
});

test('packet HLS stops the reader on an old-generation segment response', async () => {
  // The production web compiler resolves mediabunny to source. Keep the test
  // project from compiling the dependency just to exercise the reader.
  const load = (path: string) => import(path);
  const { SegmentReader } = await load('../web/engine/core/source/segments');
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'location');
  Object.defineProperty(globalThis, 'location', { configurable: true, value: new URL(origin) });
  try {
    let reads = 0;
    const reasons: unknown[] = [];
    const reader = new SegmentReader(origin + '/index.m3u8', async () => { reads++; return lost(); },
      undefined, undefined, false, (reason: unknown) => reasons.push(reason));
    const signal = new AbortController().signal;
    const read = (path: string) => reader['object'](origin + '/' + path, signal);
    for (const path of ['segment.m4s', 'other.m4s']) {
      const reason = await read(path).catch((error: unknown) => error);
      expect(isOriginalLostError(reason)).toBe(true);
    }
    expect(reads).toBe(1);
    expect(reasons).toHaveLength(1);
    expect(reader.networkRetries).toBe(0);
  } finally {
    if (saved) Object.defineProperty(globalThis, 'location', saved);
    else Reflect.deleteProperty(globalThis, 'location');
  }
});
