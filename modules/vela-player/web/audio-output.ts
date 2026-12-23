import type { AudioOutputCapabilities } from '@vela/protocol/types';

/** What reaches the speakers: a browser has no bitstream path, so every codec is decoded to PCM in
 * the page and mixed or folded to the output device's channels (at most 7.1; the engine renders no
 * height layout). An unknown output counts as stereo. The original-playback engine's AudioContext
 * runs at 48 kHz, so it resamples higher rates; a media element is not bound to that rate. */
export function audioOutputCapabilities(maxChannelCount: number | null, engine = false): AudioOutputCapabilities {
  const count = maxChannelCount ?? 2;
  return {
    passthrough: [],
    immersive: [],
    maxChannels: count >= 8 ? 8 : count >= 6 ? 6 : 2,
    ...(engine ? { maxSampleRate: 48000 } : {}),
    lossless: true,
  };
}

async function destinationChannels(): Promise<number | null> {
  if (typeof AudioContext !== 'function') return null;
  // A suspended context needs no user activation and reports the current output device.
  const context = new AudioContext({ latencyHint: 'playback' });
  try {
    const count = context.destination.maxChannelCount;
    return Number.isSafeInteger(count) && count > 0 ? count : null;
  } finally {
    void context.close().catch(() => {});
  }
}

/** The page's audio output, declared on every request: without it a server cannot tell stereo speakers
 * from a receiver, and surround converted for stereo speakers can lose its center channel (dialogue).
 * `engine` is true when original playback renders through the AudioContext. Otherwise a media element
 * plays, and an installed app whose system player takes surround itself declares that as a host fact,
 * because the AudioContext does not describe that route. */
export async function webAudioOutput(engine: boolean, scope: unknown = globalThis,
  measure: () => Promise<number | null> = destinationChannels): Promise<AudioOutputCapabilities> {
  const host = (scope as { __VELA_WEB_APP_HOST__?: { mediaAudioChannels?: number } }).__VELA_WEB_APP_HOST__;
  const channels = (engine ? undefined : host?.mediaAudioChannels) ?? await measure().catch(() => null);
  return audioOutputCapabilities(channels, engine);
}
