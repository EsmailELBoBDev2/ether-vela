import { expect, test } from 'bun:test';
import { playbackEngine, playbackSurface } from '../src/playback-surface';
import { mpvCapabilities } from '../src/windows/mpv-format';

test('the guide and Watch select the same engine for mounting and declaring capabilities', () => {
  const browser = { mount: 'browser', capabilities: { videoCodecs: ['h264'], mse: true } };
  const libmpv = { mount: 'libmpv', capabilities: mpvCapabilities({ hdrDisplay: true, passthrough: [] }) };
  const embedded = playbackEngine(playbackSurface({ ambient: true }), browser, libmpv);
  expect(embedded).toBe(browser);
  expect(playbackEngine(playbackSurface({ tile: 0 }), browser, libmpv)).toBe(browser);
  const watch = playbackEngine(playbackSurface({}), browser, libmpv);
  expect(watch).toBe(libmpv);
  expect(watch.capabilities.videoCodecs).toContain('hevc');
  expect(libmpv.capabilities.dolbyVisionReshape).toContain('5');
  expect(playbackEngine(playbackSurface({}), browser, undefined)).toBe(browser);
});
