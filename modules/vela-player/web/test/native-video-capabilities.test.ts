import { expect, test } from 'bun:test';
import { nativeNegotiationVideoCodecs } from '../native-video-capabilities';

test('HEVC negotiation requires the host fact and a successful MP4 codec probe', () => {
  const formats: [string, string][] = [
    ['h264', 'video/mp4; codecs="avc1.42E01E"'],
    ['hevc', 'video/mp4; codecs="hvc1.1.6.L93.B0"'],
    ['av1', 'video/mp4; codecs="av01.0.05M.08"'],
  ];
  const host = { __VELA_WEB_APP_HOST__: { nativeVideoCodecs: ['hevc'] } };
  expect(nativeNegotiationVideoCodecs(formats, () => true, {})).toEqual(['h264']);
  expect(nativeNegotiationVideoCodecs(formats, () => true, host)).toEqual(['h264', 'hevc']);
  expect(nativeNegotiationVideoCodecs(formats, mime => mime.includes('avc1'), host)).toEqual(['h264']);
});

test('a web player without an external payload leaves the browser pipeline available', async () => {
  const { bundledRuntimeServices } = await import('../engine/host/bundled-runtime');
  const services = bundledRuntimeServices();
  await services.probe();
  expect(services.originalPlayback).toBeUndefined();
  expect(services.hls).toBe(false);
  expect(services.live).toBe(false);
});
