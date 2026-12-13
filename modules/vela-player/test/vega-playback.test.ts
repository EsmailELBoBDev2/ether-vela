import { afterEach, expect, test } from 'bun:test';
import type { PlaybackPlan } from '../../../packages/player-api/src/types';
import { mediaReference, mediaRequest, mediaURL, setBrokerOrigin, setMediaAccess } from '../src/vega/media-access';
import { fileHlsFallback, fileOpenTimeout, mediaTime, qualityForVariant, titleTime, variantForQuality } from '../src/vega/timeline';
import { QUIET_SECONDS } from '../../../packages/core/src/store/stall';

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

test('progressive playback accepts HTTP on the configured server, not other origins or schemes', async () => {
  const lan = 'http://10.77.0.1:32550';
  setMediaAccess({ origin: lan, pathPrefix: '/sessions/', headers: async () => ({}),
    nativeURL: async url => `${url}?grant=fixture` });
  await expect(mediaURL('/sessions/file.mp4')).resolves.toBe(`${lan}/sessions/file.mp4?grant=fixture`);
  await expect(mediaURL('http://10.77.0.1:32551/sessions/file.mp4')).rejects.toThrow();
  setMediaAccess({ origin: 'ftp://ether.example', pathPrefix: '/sessions/', headers: async () => ({}) });
  await expect(mediaURL('/sessions/file.mp4')).rejects.toThrow();
});

test('cleartext file fallback keeps the same source and timeline unless Ether names the path', () => {
  const reference = { mimeType: 'video/mp4', qualities: [], boundaries: [] };
  const original = { ...reference, id: 'file', kind: 'direct', transport: 'file', readiness: 'ready',
    url: '/video.mp4', sourceId: 'release-a', timelineId: 'title-a' } as const;
  const remux = { ...reference, id: 'remux', kind: 'remux', transport: 'hls', readiness: 'on-demand',
    sourceId: 'release-a', timelineId: 'title-a' } as const;
  const other = { ...remux, id: 'other', sourceId: 'release-b' } as const;
  const plan: PlaybackPlan = {
    sessionId: 'session', sourceGeneration: 1, seekGeneration: 1, revision: 1,
    state: 'ready', positionSeconds: 12, selectedPathId: original.id, paths: [original, other, remux],
    audioTracks: [], subtitleTracks: [], selectedSubtitleTrackId: null, chapters: [], fallback: { state: 'idle' },
  };
  expect(fileHlsFallback(plan, original)).toBe(remux);
  expect(fileOpenTimeout(fileHlsFallback(plan, original))).toBeLessThan(QUIET_SECONDS[0] * 1000);
  expect(fileOpenTimeout(undefined)).toBeGreaterThan(fileOpenTimeout(remux));
  expect(fileHlsFallback({ ...plan, paths: [original, other] }, original)).toBeUndefined();
  expect(fileHlsFallback({ ...plan, fallback: { state: 'ready', pathId: other.id } }, original)).toBe(other);
});
