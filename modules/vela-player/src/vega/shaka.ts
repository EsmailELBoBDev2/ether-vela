import type { VideoPlayer } from '@amazon-devices/react-native-w3cmedia';
import { mediaRequest } from './media-access';
import type { Variant } from './timeline';

export interface AdaptivePlayer {
  attach(video: VideoPlayer): Promise<void>;
  load(url: string, startTime: number, mime: string): Promise<void>;
  destroy(): Promise<void>;
  configure(settings: object): boolean;
  getVariantTracks(): Variant[];
  selectVariantTrack(track: Variant, clearBuffer: boolean, safeMargin: number): void;
  seekRange(): { start: number; end: number };
  getStats(): { estimatedBandwidth: number };
  addEventListener(event: string, listener: (event: { detail?: ShakaError }) => void): void;
}

export interface ShakaError {
  code?: number;
  category?: number;
  severity?: number;
  data?: unknown[];
}

let runtime: any;

function shakaRuntime() {
  if (runtime) return runtime;
  // Metro resolves this to the Amazon-patched build in the Vega host only.
  const shaka = require('@vela/vega-shaka').default;
  const { Error: MediaError, AbortableOperation } = shaka.util;
  const { NetworkingEngine } = shaka.net;
  const request = (uri: string, options: { method: string; headers: Record<string, string> }, type: number,
    progress: (elapsed: number, bytes: number, remaining: number) => void) => {
    const abort = new AbortController();
    const began = Date.now();
    const promise = (async () => {
      try {
        const response = await mediaRequest(uri, { method: options.method, headers: options.headers, signal: abort.signal });
        if (!response.ok) {
          throw new MediaError(MediaError.Severity.RECOVERABLE, MediaError.Category.NETWORK,
            MediaError.Code.BAD_HTTP_STATUS, '', response.status);
        }
        const headers: Record<string, string> = {};
        response.headers.forEach((value, key) => { headers[key] = value; });
        const data = await response.arrayBuffer();
        if (type === NetworkingEngine.RequestType.SEGMENT && data.byteLength) {
          progress(Math.max(1, Date.now() - began), data.byteLength, 0);
        }
        return { uri, originalUri: uri, data, headers, status: response.status };
      } catch (error) {
        if (error instanceof MediaError) throw error;
        throw new MediaError(MediaError.Severity.RECOVERABLE, MediaError.Category.NETWORK,
          abort.signal.aborted ? MediaError.Code.OPERATION_ABORTED : MediaError.Code.HTTP_ERROR);
      }
    })();
    // RN's fetch does not expose a streaming body. Report transfer after each
    // complete media response so the ABR estimator still gets segment samples.
    return new AbortableOperation(promise, () => { abort.abort(); return Promise.resolve(); });
  };
  NetworkingEngine.unregisterScheme('http');
  NetworkingEngine.unregisterScheme('https');
  NetworkingEngine.registerScheme('http', request, NetworkingEngine.PluginPriority.APPLICATION, true);
  NetworkingEngine.registerScheme('https', request, NetworkingEngine.PluginPriority.APPLICATION, true);
  shaka.media.ClosedCaptionParser.unregisterParser('video/mp4');
  shaka.media.ClosedCaptionParser.unregisterParser('video/mp2t');
  runtime = shaka;
  return shaka;
}

export function adaptivePlayer(video: VideoPlayer, audio?: { language: string; name: string }): AdaptivePlayer {
  // The SDK sample's document shim supplies a video for Shaka's type probes.
  (globalThis as typeof globalThis & { gmedia?: VideoPlayer }).gmedia = video;
  const shaka = shakaRuntime();
  const player: AdaptivePlayer = new shaka.Player();
  const retryParameters = { maxAttempts: 3, baseDelay: 350, timeout: 15_000 };
  player.configure({
    preferredAudioLanguage: audio?.language ?? '',
    preferredAudioLabel: audio?.name ?? '',
    abr: { enabled: true, restrictions: { maxWidth: 1920, maxHeight: 1080 } },
    restrictions: { maxWidth: 1920, maxHeight: 1080 },
    streaming: { bufferingGoal: 24, rebufferingGoal: 4, bufferBehind: 20, retryParameters },
    manifest: { retryParameters, hls: { disableClosedCaptionsDetection: true, useSafariBehaviorForLive: false } },
  });
  return player;
}

export function releaseProbeVideo(video: VideoPlayer) {
  const host = globalThis as typeof globalThis & { gmedia?: VideoPlayer };
  if (host.gmedia === video) delete host.gmedia;
}
