import { hlsVariantReferences, type HlsVariantReference } from './hls';
import type { MediaFetch } from './media-auth';
import type { Rendition } from './model';
import { MediaHttpError } from './read-retry';

export async function readAdaptiveMaster(url: string, signal: AbortSignal, fetcher: MediaFetch = fetch): Promise<HlsVariantReference[]> {
  const response = await fetcher(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    credentials: 'same-origin', redirect: 'error' });
  if (!response.ok) throw MediaHttpError.from(response);
  const text = await response.text();
  signal.throwIfAborted();
  if (text.length > 1024 * 1024) throw new Error('Invalid HLS manifest');
  const variants = hlsVariantReferences(text, response.url || url);
  if (!variants.length) throw new Error('Adaptive HLS master has no variants');
  return variants;
}

/** The plan describes the codecs and IDs. The master controls eligibility, ordering and media URLs. */
export function masterRenditions(variants: HlsVariantReference[], offers: Rendition[]): Rendition[] {
  const identity = (value: string) => {
    const url = new URL(value);
    return url.origin + url.pathname;
  };
  const byPath = new Map(offers.map(offer => [identity(offer.url), offer]));
  return variants.flatMap(({ url, speed }) => {
    const offer = byPath.get(identity(url));
    return offer ? [{ ...offer, url, encodeSpeed: offer.copyRung ? undefined : (offer.encodeSpeed ?? speed) }] : [];
  });
}
