import type { ImageSubtitleListing } from '../wire';
import { base64 } from './trickplay';
import { brokerMediaURL, imageSubtitleFormat } from './media';

export { imageSubtitleFormat } from './media';

const TOKEN = '{window}';
const LIMIT = 8 * 1024 * 1024;
const CLOCK_WRAP = 2 ** 32 / 90;
const MAX_RETRIES = 4;

export function imageSubtitleWindow(listing: ImageSubtitleListing, titleMs: number): number {
  const index = Math.max(0, Math.floor(titleMs / listing.windowDurationMs));
  return listing.windowCount > 0 ? Math.min(index, listing.windowCount - 1) : index;
}

export function nextImageSubtitleWindow(listing: ImageSubtitleListing, current: number): number | undefined {
  if (!listing.windowCount || current + 1 < listing.windowCount) return current + 1;
}

/** A packet's unsigned 90 kHz clock can wrap. Unwrap near the requested title window. */
export function imageSubtitleTitleMs(pts90k: number, offsetMs: number, nearTitleMs: number): number {
  const title = pts90k / 90 + offsetMs;
  return title + Math.round((nearTitleMs - title) / CLOCK_WRAP) * CLOCK_WRAP;
}

export function imageSubtitleRetryMs(header: string | null, retries: number, now = Date.now()): number | undefined {
  if (retries >= MAX_RETRIES) return;
  const seconds = header?.trim() ?? '';
  const delay = /^\d+$/.test(seconds) ? Number(seconds) * 1000 : Date.parse(seconds) - now;
  return Number.isFinite(delay) ? Math.max(100, Math.min(5000, delay)) : 1000;
}

export class ImageSubtitleFallback {
  private attempted = new Set<string>();
  take(key: string, canBurnIn: boolean, error: unknown): boolean {
    if (!canBurnIn || !(error instanceof ImageSubtitleUnavailable) || this.attempted.has(key)) return false;
    this.attempted.add(key);
    return true;
  }
}

export class ImageSubtitleUnavailable extends Error {
  constructor() { super('The server could not load the image subtitle window'); }
}

type FetchMedia = (url: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'headers' | 'json' | 'body'>>;
type Wait = (ms: number, signal: AbortSignal) => Promise<void>;
export interface ImageSubtitleWindow { index: number; bytes: Uint8Array; previous?: number }

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export class ImageSubtitleSource {
  private readonly listingURL: string;
  private readonly origin: string;
  private listing?: ImageSubtitleListing;
  private readonly windows = new Map<number, ImageSubtitleWindow>();

  constructor(listingURL: string, private readonly trackId: string, private readonly fetchMedia: FetchMedia,
    private readonly wait: Wait = delay) {
    this.origin = new URL(listingURL).origin;
    this.listingURL = brokerMediaURL(this.origin, listingURL, 'image subtitle listing');
  }

  private read(url: string, signal: AbortSignal) {
    return this.fetchMedia(url, { credentials: 'omit', redirect: 'error', signal });
  }

  async describe(signal: AbortSignal): Promise<ImageSubtitleListing> {
    if (this.listing) return this.listing;
    const response = await this.read(this.listingURL, signal);
    if (response.status !== 200) throw new Error('Image subtitle listing unavailable');
    const listing: ImageSubtitleListing = await response.json();
    if (!listing || listing.trackId !== this.trackId ||
        !imageSubtitleFormat(listing.format) ||
        listing.extension !== (listing.format === 'pgs' ? 'sup' : 'mks') ||
        !Number.isSafeInteger(listing.windowDurationMs) || listing.windowDurationMs <= 0 ||
        !Number.isSafeInteger(listing.windowCount) || listing.windowCount < 0 ||
        !Number.isSafeInteger(listing.durationMs) || listing.durationMs < 0 ||
        !Number.isSafeInteger(listing.timestampOffsetMs) ||
        typeof listing.windowUrlTemplate !== 'string' || listing.windowUrlTemplate.split(TOKEN).length !== 2) {
      throw new Error('Invalid image subtitle listing');
    }
    this.url(listing, 0);
    return this.listing = listing;
  }

  private url(listing: ImageSubtitleListing, index: number): string {
    const url = brokerMediaURL(this.origin, listing.windowUrlTemplate.replace(TOKEN, String(index)), 'image subtitle window');
    // The template must preserve the listing grant, track and source revision verbatim.
    if (url !== this.listingURL + (this.listingURL.includes('?') ? '&' : '?') + 'window=' + index) {
      throw new Error('Invalid image subtitle window URL');
    }
    return url;
  }

  async window(listing: ImageSubtitleListing, index: number, signal: AbortSignal): Promise<ImageSubtitleWindow> {
    const first = Math.min(0, Math.floor(listing.timestampOffsetMs / listing.windowDurationMs));
    if (!Number.isSafeInteger(index) || index < first || (listing.windowCount > 0 && index >= listing.windowCount)) {
      throw new Error('Image subtitle window is outside the title');
    }
    const cached = this.windows.get(index);
    if (cached) {
      this.windows.delete(index);
      this.windows.set(index, cached);
      return cached;
    }
    const url = this.url(listing, index);
    for (let retries = 0; ; retries++) {
      const response = await this.read(url, signal);
      if (response.status === 202) {
        const ms = imageSubtitleRetryMs(response.headers.get('retry-after'), retries);
        await response.body?.cancel();
        if (ms === undefined) throw new Error('Image subtitle window is still pending');
        await this.wait(ms, signal);
        continue;
      }
      if (response.status === 502) {
        const error = await response.json().catch(() => null);
        if (error?.code === 'subtitle_window_unavailable') throw new ImageSubtitleUnavailable();
      }
      if (response.status !== 200) throw new Error('Image subtitle window unavailable');
      const link = /<([^>]+)>;\s*rel="?prev"?(?:[,;\s]|$)/i.exec(response.headers.get('link') ?? '');
      if (link && brokerMediaURL(this.origin, link[1]!, 'previous image subtitle window') !== this.url(listing, index - 1)) {
        throw new Error('Invalid previous image subtitle window');
      }
      let bytes = new Uint8Array();
      if (response.headers.get('content-type')?.split(';')[0] === 'application/json') {
        const json = await response.json();
        if (json?.status !== 'empty' || json.window !== index) throw new Error('Invalid empty image subtitle window');
      } else {
        if (Number(response.headers.get('content-length')) > LIMIT) {
          await response.body?.cancel();
          throw new Error('Image subtitle window exceeds size limit');
        }
        // Bound chunked bodies too. Cancel the request as soon as it exceeds the limit.
        const reader = response.body?.getReader();
        if (!reader) throw new Error('Missing image subtitle window body');
        let size = 0;
        const chunks = [];
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > LIMIT) {
              await reader.cancel();
              throw new Error('Image subtitle window exceeds size limit');
            }
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }
        bytes = new Uint8Array(size);
        let start = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, start);
          start += chunk.byteLength;
        }
      }
      signal.throwIfAborted();
      const result = { index, bytes, previous: link ? index - 1 : undefined };
      this.windows.set(index, result);
      if (this.windows.size > 3) this.windows.delete(this.windows.keys().next().value!);
      return result;
    }
  }
}

export interface PgsDisplaySet { titleMs: number; segments: string }

function supDisplaySets(window: ImageSubtitleWindow, listing: ImageSubtitleListing): PgsDisplaySet[] {
  const { bytes, index } = window;
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const output: PgsDisplaySet[] = [];
  const sample = new Uint8Array(bytes.length);
  let size = 0;
  let pts: number | undefined;
  for (let cursor = 0; cursor < bytes.length;) {
    if (cursor + 13 > bytes.length || input.getUint16(cursor) !== 0x5047) throw new Error('Invalid SUP packet');
    const type = input.getUint8(cursor + 10);
    const length = input.getUint16(cursor + 11);
    const end = cursor + 13 + length;
    if (end > bytes.length) throw new Error('Truncated SUP packet');
    if (type === 0x16) pts = input.getUint32(cursor + 2);
    // Media3 takes PGS segments without the SUP magic and packet clocks.
    sample.set(bytes.subarray(cursor + 10, end), size);
    size += end - cursor - 10;
    if (type === 0x80) {
      if (pts !== undefined) output.push({
        titleMs: imageSubtitleTitleMs(pts, listing.timestampOffsetMs, index * listing.windowDurationMs),
        segments: base64(sample.subarray(0, size)),
      });
      pts = undefined;
      size = 0;
    }
    cursor = end;
  }
  return output.sort((a, b) => a.titleMs - b.titleMs);
}

export interface PgsWindow {
  startMs: number;
  endMs: number;
  displays: PgsDisplaySet[];
}

export async function readPgsWindow(source: ImageSubtitleSource, listing: ImageSubtitleListing,
  index: number, signal: AbortSignal, previous?: PgsWindow): Promise<PgsWindow> {
  const startMs = index * listing.windowDurationMs;
  const endMs = Math.min(startMs + listing.windowDurationMs, listing.durationMs || Infinity);
  const window = await source.window(listing, index, signal);
  const displays = supDisplaySets(window, listing).filter(display => display.titleMs < endMs);
  let tail = displays.filter(display => display.titleMs < startMs).at(-1);
  if (window.previous !== undefined && !tail && displays[0]?.titleMs !== startMs) {
    if (previous?.endMs === startMs) {
      tail = previous.displays.at(-1);
    } else {
      for (let earlier: number | undefined = window.previous; earlier !== undefined;) {
        const prior = await source.window(listing, earlier, signal);
        tail = supDisplaySets(prior, listing).filter(display => display.titleMs < startMs).at(-1);
        if (tail) break;
        earlier = prior.previous;
      }
    }
  }
  const inside = displays.filter(display => display.titleMs >= startMs);
  return { startMs, endMs, displays: tail ? [tail, ...inside] : inside };
}

/** Clock-driven delivery of the current window and, when ready, its immediate successor. */
export class PgsSubtitlePlayback {
  private request?: AbortController;
  private listing?: ImageSubtitleListing;
  private index?: number;
  private seekGeneration?: number;
  private current?: PgsWindow;
  private prefetched?: PgsWindow;
  private unavailableAhead?: { index: number; error: ImageSubtitleUnavailable };

  constructor(private readonly source: ImageSubtitleSource) {}

  stop() {
    this.request?.abort();
    this.request = undefined;
  }

  update(titleMs: number, seekGeneration: number, available: (window: PgsWindow) => void,
    failed: (error: unknown) => void): Promise<void> | undefined {
    if (!Number.isFinite(titleMs)) return;
    const wanted = this.listing ? imageSubtitleWindow(this.listing, titleMs) : undefined;
    if (this.request && wanted === this.index && seekGeneration === this.seekGeneration) return;
    this.stop();
    const controller = new AbortController();
    this.request = controller;
    this.index = wanted;
    this.seekGeneration = seekGeneration;
    return this.load(titleMs, controller.signal, available).catch(error => {
      if (!controller.signal.aborted) failed(error);
    });
  }

  private async load(titleMs: number, signal: AbortSignal, available: (window: PgsWindow) => void) {
    const listing = this.listing ?? await this.source.describe(signal);
    signal.throwIfAborted();
    this.listing = listing;
    if (listing.format !== 'pgs') throw new Error('Unexpected image subtitle format');
    const index = imageSubtitleWindow(listing, titleMs);
    this.index = index;
    if (this.unavailableAhead?.index === index) throw this.unavailableAhead.error;
    const start = index * listing.windowDurationMs;
    const cached = [this.current, this.prefetched].find(item => item?.startMs === start);
    const current = cached ?? await readPgsWindow(this.source, listing, index, signal, this.current);
    signal.throwIfAborted();
    this.current = current;
    available(current);

    const next = nextImageSubtitleWindow(listing, index);
    if (next === undefined || this.unavailableAhead?.index === next) return;
    let prefetched: PgsWindow;
    try {
      prefetched = this.prefetched?.startMs === current.endMs ? this.prefetched :
        await readPgsWindow(this.source, listing, next, signal, current);
    } catch (error) {
      // A failure ahead of the playhead must not transcode video the client can still play.
      if (!signal.aborted && error instanceof ImageSubtitleUnavailable) this.unavailableAhead = { index: next, error };
      return;
    }
    signal.throwIfAborted();
    this.prefetched = prefetched;
    available({ startMs: start, endMs: prefetched.endMs,
      displays: [...current.displays, ...prefetched.displays.filter(display => display.titleMs >= current.endMs)] });
  }
}
