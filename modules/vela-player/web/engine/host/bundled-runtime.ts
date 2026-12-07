import { playerCapabilities } from '../../capabilities';
import type { OriginalPlaybackCapabilities } from '@vela/protocol/types';
import type { OriginalRuntimeOptions } from '../universal/loader';
import type { BrowserRuntimeServices } from './services';

function installedAssets(assetBaseURL: string): OriginalRuntimeOptions['assets'] {
  const base = new URL(assetBaseURL, location.origin);
  const identity = /\/player\/([a-f0-9]{64})\/$/.exec(base.pathname);
  if (
    !identity ||
    base.origin !== location.origin ||
    base.username ||
    base.password ||
    base.search ||
    base.hash
  )
    throw new Error('Player assets require a same-origin immutable base');
  return {
    baseURL: new URL('libraries/', base).href,
    audioDecoderURL: new URL('libraries/audio-decoders/', base).href,
    videoDecoderURL: new URL('libraries/video-decoders/', base).href,
    subtitleBaseURL: new URL('libraries/subtitles/', base).href,
    assetKey: identity[1],
  };
}

/** Metro owns core JavaScript. The optional payload enables additional decoder and subtitle formats. */
export function bundledRuntimeServices(assetBaseURL?: string): BrowserRuntimeServices & { probe(): Promise<void> } {
  const assets = assetBaseURL ? installedAssets(assetBaseURL) : undefined;
  let originalPlayback: OriginalPlaybackCapabilities | undefined;
  return {
    get originalPlayback() { return originalPlayback; },
    async probe() {
      if (assets) originalPlayback = (await playerCapabilities().catch(() => undefined))?.originalPlayback;
    },
    hls: !!assets,
    live: !!assets,
    async create(options) {
      if (!assets) throw new Error('Original playback requires decoder assets');
      const { UniversalRuntime } = await import('../core/adapter');
      options.signal.throwIfAborted();
      return new UniversalRuntime({ ...options, assets });
    },
    async createSubtitles(options) {
      const { SubtitleSession } = await import('../universal/subtitles/session');
      options.signal.throwIfAborted();
      return new SubtitleSession({ ...options, assetBaseURL: assets?.subtitleBaseURL });
    },
  };
}
