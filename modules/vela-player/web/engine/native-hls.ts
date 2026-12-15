import { MediaHttpError } from './read-retry';
import { cancelled } from './session';
import { defaultHlsVariant, hlsDolbyVision, hlsVariants } from './hls';
import type { MediaFetch } from './media-auth';

/** Preserve native ABR for server-declared adaptive masters. Other multivariant sources use their default. */
export async function nativeMediaPlaylist(
  url: string,
  signal: AbortSignal,
  depth = 0,
  fetcher: MediaFetch = (...args) => fetch(...args),
  adaptive = false,
): Promise<{ url: string; duration: number | null; dolbyVision?: ReturnType<typeof hlsDolbyVision> }> {
  if (depth > 1) throw new Error('Nested HLS masters are unsupported');
  const response = await fetcher(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    credentials: 'same-origin',
    redirect: 'error',
  });
  if (!response.ok) throw MediaHttpError.from(response);
  const text = await response.text();
  cancelled(signal);
  if (text.length > 1024 * 1024 || !text.trimStart().startsWith('#EXTM3U'))
    throw new Error('Invalid HLS manifest');
  const resolved = response.url || url;
  const variant = defaultHlsVariant(text, resolved);
  const declarations = text.split(/\r?\n/).map(line => line.trim())
    .filter(line => line.startsWith('#EXT-X-STREAM-INF:')).map(hlsDolbyVision);
  const first = declarations[0];
  if (variant && adaptive) {
    hlsVariants(text, resolved);
    const common = first && declarations.every(value => value?.dvProfile === first.dvProfile);
    return { url: resolved, duration: null, ...(common ? { dolbyVision: first } : {}) };
  }
  const hasCaptions = /^#EXT-X-MEDIA:[^\r\n]*\bTYPE=CLOSED-CAPTIONS(?:,|\r?$)/m.test(text);
  const declaresHDR = !!first || /^#EXT-X-STREAM-INF:[^\r\n]*\bVIDEO-RANGE=(?:PQ|HLG)(?:,|\r?$)/m.test(text);
  if (variant && (text.match(/^#EXT-X-STREAM-INF:/gm)?.length === 1) && (hasCaptions || declaresHDR))
    return { url: resolved, duration: null, ...(first ? { dolbyVision: first } : {}) };
  if (!variant) {
    const lines = text.split(/\r?\n/).map((line) => line.trim());
    const durations = lines
      .filter((line) => line.startsWith('#EXTINF:'))
      .map((line) => Number(line.slice(8).split(',')[0]));
    const duration =
      lines.includes('#EXT-X-ENDLIST') &&
      durations.length > 0 &&
      durations.every((d) => Number.isFinite(d) && d > 0)
        ? durations.reduce((a, b) => a + b, 0)
        : null;
    return { url: resolved, duration };
  }
  const selected = await nativeMediaPlaylist(variant, signal, depth + 1, fetcher);
  return first ? { ...selected, dolbyVision: first } : selected;
}
