import { afterEach, expect, test } from 'bun:test';
import type { PlaybackPlan } from '../../../packages/player-api/src/types';
import { mediaReference, mediaRequest, mediaURL, setBrokerOrigin, setMediaAccess } from '../src/vega/media-access';
import { mediaTime, qualityForVariant, titleTime, variantForQuality } from '../src/vega/timeline';

const origin = 'https://ether.example';
const fetchOriginal = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchOriginal;
  setMediaAccess(null);
});

test('a reissued HLS presentation keeps its offset out of the decoder clock', () => {
  expect(mediaTime(96, 90)).toBe(6);
  expect(mediaTime(87, 90)).toBe(0);
  expect(titleTime(6, 90)).toBe(96);
});

test('only uniquely identified manifest variants get Ether quality IDs', () => {
  const hd = { id: 'hd', url: '', width: 1280, height: 720, bitrate: 3_000_000, videoCodec: 'avc1' };
  const path: PlaybackPlan['paths'][number] = {
    id: 'stream', kind: 'remux', transport: 'hls', mimeType: 'application/x-mpegURL',
    readiness: 'ready', url: '', qualities: [hd], boundaries: [],
  };
  const track = { id: 1, active: true, bandwidth: 3_000_000, width: 1280, height: 720 };
  expect(qualityForVariant(path, track)?.id).toBe('hd');
  expect(qualityForVariant(path, { ...track, bandwidth: 2_000_000 })).toBeUndefined();
  expect(qualityForVariant({ ...path, qualities: [hd, { ...hd, id: 'duplicate' }] }, track)).toBeUndefined();
  const alternate = { ...track, id: 2, active: false, audioId: 20 };
  const selected = { ...track, audioId: 10 };
  expect(variantForQuality(path, [alternate, selected], 'hd')).toBe(selected);
});

test('scoped media rejects a foreign redirect and preserves the Range request', async () => {
  setBrokerOrigin(origin);
  expect(() => mediaReference('https://unrelated.example/sessions/media/lease')).toThrow();
  expect(() => mediaReference('/sessions/media-backup/file.mp4')).toThrow();
  globalThis.fetch = (async (url, options) => {
    expect(url).toBe(origin + '/sessions/media/lease');
    expect(options?.redirect).toBe('error');
    expect(options?.headers).toEqual({ Range: 'bytes=0-10' });
    return Response.redirect('https://unrelated.example/file.mp4');
  }) as typeof fetch;
  await expect(mediaRequest('/sessions/media/lease', { headers: { Range: 'bytes=0-10' } })).rejects.toThrow();
});

test('a native grant cannot replace the progressive URL with a foreign destination', async () => {
  setMediaAccess({
    origin, pathPrefix: '/sessions/', headers: async () => ({}),
    nativeURL: async () => 'https://unrelated.example/sessions/file.mp4',
  });
  await expect(mediaURL('/sessions/file.mp4')).rejects.toThrow();
});
