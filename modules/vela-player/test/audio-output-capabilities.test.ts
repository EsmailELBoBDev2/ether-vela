import { expect, test } from 'bun:test';
import { audioOutputCapabilities, webAudioOutput } from '../web/audio-output';

test('a browser declares decoded PCM only, up to the output device and the engine layouts', () => {
  expect(audioOutputCapabilities(2)).toEqual({ passthrough: [], immersive: [], maxChannels: 2, lossless: true });
  // Only the original-playback engine is held to its 48 kHz AudioContext.
  expect(audioOutputCapabilities(2, true).maxSampleRate).toBe(48000);
  expect(audioOutputCapabilities(6).maxChannels).toBe(6);
  // A 7.1 receiver over HDMI exposes eight channels; wider devices still get 7.1, the widest engine layout.
  expect(audioOutputCapabilities(8).maxChannels).toBe(8);
  expect(audioOutputCapabilities(16).maxChannels).toBe(8);
  expect(audioOutputCapabilities(null).maxChannels).toBe(2);
  expect(audioOutputCapabilities(1).maxChannels).toBe(2);
});

test('the output is measured with and without original playback, and stereo when it cannot be', async () => {
  for (const engine of [false, true]) {
    expect((await webAudioOutput(engine, {}, async () => 2)).maxChannels).toBe(2);
    expect((await webAudioOutput(engine, {}, async () => 8)).maxChannels).toBe(8);
    expect((await webAudioOutput(engine, {}, async () => null)).maxChannels).toBe(2);
    expect((await webAudioOutput(engine, {}, async () => { throw new Error('no audio device'); })).maxChannels).toBe(2);
  }
});

test("an installed app's own media route decides for media elements, not for the engine", async () => {
  const host = { __VELA_WEB_APP_HOST__: { mediaAudioChannels: 6 } };
  expect((await webAudioOutput(false, host, async () => 2)).maxChannels).toBe(6);
  expect((await webAudioOutput(true, host, async () => 2)).maxChannels).toBe(2);
});
