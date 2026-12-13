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
    return error instanceof ImageSubtitleUnavailable && this.takeUnsupported(key, canBurnIn);
  }
  takeUnsupported(key: string, canBurnIn: boolean): boolean {
    if (!canBurnIn || this.attempted.has(key)) return false;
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
    const { fetchMedia } = this;
    return fetchMedia(url, { credentials: 'omit', redirect: 'error', signal });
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

interface PgsSegment { type: number; payload: Uint8Array }
interface SupDisplay { titleMs: number; composition: Uint8Array; segments: PgsSegment[] }
const PCS = 0x16, PDS = 0x14, ODS = 0x15, END = 0x80;
const EPOCH_START = 0x80, ACQUISITION = 0x40;
const MAX_OBJECT_PIXELS = 4096 * 4096;
const u16 = (bytes: Uint8Array, at: number) => (bytes[at]! << 8) | bytes[at + 1]!;

function supDisplaySets(window: ImageSubtitleWindow, listing: ImageSubtitleListing): SupDisplay[] {
  const { bytes, index } = window;
  const input = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const output: SupDisplay[] = [];
  let display: SupDisplay | undefined;
  for (let cursor = 0; cursor < bytes.length;) {
    if (cursor + 13 > bytes.length || input.getUint16(cursor) !== 0x5047) throw new Error('Invalid SUP packet');
    const type = input.getUint8(cursor + 10);
    const end = cursor + 13 + input.getUint16(cursor + 11);
    if (end > bytes.length) throw new Error('Truncated SUP packet');
    const payload = bytes.subarray(cursor + 13, end);
    if (type === PCS) {
      if (payload.length < 11) throw new Error('Truncated PGS composition');
      display = { composition: payload, segments: [],
        titleMs: imageSubtitleTitleMs(input.getUint32(cursor + 2), listing.timestampOffsetMs, index * listing.windowDurationMs) };
    } else if (type === END) {
      if (display) output.push(display);
      display = undefined;
    } else {
      display?.segments.push({ type, payload });
    }
    cursor = end;
  }
  return output;
}

function encodePgs(segments: readonly PgsSegment[]): string {
  const bytes = new Uint8Array(segments.reduce((sum, segment) => sum + 3 + segment.payload.length, 0));
  const header = new DataView(bytes.buffer);
  let at = 0;
  for (const { type, payload } of segments) {
    bytes[at] = type;
    header.setUint16(at + 1, payload.length);
    bytes.set(payload, at + 3);
    at += 3 + payload.length;
  }
  return base64(bytes);
}

interface PgsObject { complete: boolean; segments: Uint8Array[] }
interface PgsState {
  ready: boolean;
  palettes: Map<number, Uint8Array>;
  objects: Map<number, PgsObject>;
  tail?: PgsDisplaySet;
}

function replayPgs(display: SupDisplay, state: PgsState): PgsDisplaySet | undefined {
  const { composition, titleMs } = display;
  if (composition[7] === EPOCH_START || (!state.ready && composition[7] === ACQUISITION)) {
    state.ready = true;
    state.palettes.clear();
    state.objects.clear();
  }
  if (!state.ready) return;

  for (const { type, payload } of display.segments) {
    if (type === PDS && payload.length >= 2 && (payload.length - 2) % 5 === 0) {
      const id = payload[0]!;
      const entries = new Map<number, Uint8Array>();
      for (const data of [state.palettes.get(id), payload]) {
        if (!data) continue;
        for (let at = 2; at < data.length; at += 5) entries.set(data[at]!, data.subarray(at, at + 5));
      }
      const palette = new Uint8Array(2 + 5 * entries.size);
      palette.set(payload.subarray(0, 2));
      let at = 2;
      for (const entry of entries.values()) {
        palette.set(entry, at);
        at += entry.length;
      }
      state.palettes.set(id, palette);
    } else if (type === ODS && payload.length >= 4) {
      const id = u16(payload, 0);
      const flags = payload[3]!;
      const prior = state.objects.get(id);
      if (flags & 0x80) {
        if (payload.length < 11) throw new Error('Truncated PGS object');
        const width = u16(payload, 7), height = u16(payload, 9);
        if (!width || !height || width * height > MAX_OBJECT_PIXELS) throw new Error('PGS object exceeds size limit');
        state.objects.set(id, { complete: !!(flags & 0x40), segments: [payload] });
      } else if (prior && !prior.complete && prior.segments[0]?.[2] === payload[2]) {
        state.objects.set(id, { complete: !!(flags & 0x40), segments: [...prior.segments, payload] });
      }
    }
  }

  let objectBytes = 0;
  for (const object of state.objects.values()) {
    for (const segment of object.segments) objectBytes += segment.byteLength;
  }
  if (objectBytes > 32 * 1024 * 1024 || state.objects.size > 256) throw new Error('PGS object cache exceeds size limit');

  const palette = state.palettes.get(composition[9]!);
  const sample: PgsSegment[] = [];
  let at = 11;
  for (let n = 0; n < composition[10]!; n++) {
    const size = composition[at + 3]! & 0x80 ? 16 : 8;
    if (at + size > composition.length) throw new Error('Truncated PGS placement');
    const object = state.objects.get(u16(composition, at));
    if (!palette || !object?.complete) return { titleMs, segments: '' };
    // Media3 takes one placement per display set. Give it one self-contained sample for each object.
    const picture = new Uint8Array(11 + size);
    picture.set(composition.subarray(0, 11));
    picture[10] = 1;
    picture.set(composition.subarray(at, at + size), 11);
    sample.push({ type: PCS, payload: picture }, { type: PDS, payload: palette },
      ...object.segments.map(payload => ({ type: ODS, payload })), { type: END, payload: new Uint8Array() });
    at += size;
  }
  return { titleMs, segments: encodePgs(sample) };
}

export interface PgsWindow {
  startMs: number;
  endMs: number;
  displays: PgsDisplaySet[];
}

export interface VobSubWindow {
  startMs: number;
  endMs: number;
  documents: { index: number; matroska: string; timestampOffsetMs: number }[];
}

const vobSubHistory = new WeakMap<VobSubWindow, { index: number; bytes: number }>();

const pgsState = new WeakMap<PgsWindow, PgsState>();

export async function readPgsWindow(source: ImageSubtitleSource, listing: ImageSubtitleListing,
  index: number, signal: AbortSignal, previous?: PgsWindow): Promise<PgsWindow> {
  const startMs = index * listing.windowDurationMs;
  const endMs = Math.min(startMs + listing.windowDurationMs, listing.durationMs || Infinity);
  const chain = [];
  let bytes = 0;
  let saved: PgsState | undefined;
  for (let earlier: number | undefined = index; earlier !== undefined;) {
    const window = await source.window(listing, earlier, signal);
    bytes += window.bytes.length;
    if (bytes > 64 * 1024 * 1024) throw new Error('PGS replay exceeds size limit');
    chain.push(window);
    earlier = window.previous;
    if (earlier === index - 1 && previous?.endMs === startMs) saved = pgsState.get(previous);
    if (saved) break;
  }
  const displays = chain.reverse().flatMap(window => supDisplaySets(window, listing))
    .filter(display => display.titleMs < endMs && (!saved || display.titleMs >= startMs))
    .sort((a, b) => a.titleMs - b.titleMs);
  const epoch = displays.findIndex(display => display.composition[7] === EPOCH_START);
  const acquisition = displays.findIndex(display => display.composition[7] === ACQUISITION);
  const from = saved ? 0 : epoch >= 0 ? epoch : acquisition >= 0 ? acquisition : displays.length;
  const state: PgsState = { ready: saved?.ready ?? false, palettes: new Map(saved?.palettes), objects: new Map(saved?.objects), tail: saved?.tail };
  const inside: PgsDisplaySet[] = [];
  let tail = state.tail;
  let stamp: number | undefined;
  const seen = new Set<string>();
  for (const display of displays.slice(from)) {
    if (stamp !== display.titleMs) {
      stamp = display.titleMs;
      seen.clear();
    }
    const key = encodePgs([{ type: PCS, payload: display.composition }, ...display.segments]);
    if (seen.has(key)) continue;
    seen.add(key);
    const sample = replayPgs(display, state);
    if (!sample) continue;
    state.tail = sample;
    if (display.titleMs < startMs) tail = sample;
    else inside.push(sample);
  }
  const result = { startMs, endMs, displays: tail ? [tail, ...inside] : inside };
  pgsState.set(result, state);
  return result;
}

async function readVobSubWindow(source: ImageSubtitleSource, listing: ImageSubtitleListing,
  index: number, signal: AbortSignal, previous?: VobSubWindow): Promise<VobSubWindow> {
  const startMs = index * listing.windowDurationMs;
  const endMs = Math.min(startMs + listing.windowDurationMs, listing.durationMs || Infinity);
  const recent: VobSubWindow['documents'] = [];
  const history = previous && vobSubHistory.get(previous);
  let older: VobSubWindow['documents'] = [];
  let bytes = 0;
  // Each MKS has its own palette. Previous windows can hold an SPU that has not reached
  // its stop command yet, even when the window covering the playhead has no packets.
  for (let earlier: number | undefined = index; earlier !== undefined;) {
    if (previous && history?.index === earlier) {
      older = previous.documents;
      bytes += history.bytes;
      break;
    }
    const window = await source.window(listing, earlier, signal);
    earlier = window.previous;
    if (!window.bytes.length) continue;
    bytes += window.bytes.length;
    if (bytes > 16 * 1024 * 1024) throw new Error('VobSub replay exceeds size limit');
    recent.push({ index: window.index, matroska: base64(window.bytes), timestampOffsetMs: listing.timestampOffsetMs });
  }
  if (bytes > 16 * 1024 * 1024) throw new Error('VobSub replay exceeds size limit');
  const result = { startMs, endMs, documents: [...older, ...recent.reverse()] };
  vobSubHistory.set(result, { index, bytes });
  return result;
}

/** Clock-driven delivery of the current window and, when ready, its immediate successor. */
class ImageSubtitlePlayback<Window extends { startMs: number; endMs: number }> {
  private request?: AbortController;
  private listing?: ImageSubtitleListing;
  private index?: number;
  private seekGeneration?: number;
  private current?: Window;
  private prefetched?: Window;
  private unavailableAhead?: { index: number; error: ImageSubtitleUnavailable };
  private unavailableAtPlayhead?: ImageSubtitleUnavailable;
  private settled = false;

  constructor(private readonly source: ImageSubtitleSource, private readonly format: 'pgs' | 'vobsub',
    private readonly readWindow: (source: ImageSubtitleSource, listing: ImageSubtitleListing,
      index: number, signal: AbortSignal, previous?: Window) => Promise<Window>,
    private readonly combine: (current: Window, next: Window) => Window) {}

  stop() {
    this.request?.abort();
    this.request = undefined;
    this.unavailableAtPlayhead = undefined;
  }

  update(titleMs: number, seekGeneration: number, available: (window: Window) => void,
    failed: (error: unknown) => void, settled = true): Promise<void> | undefined {
    if (!Number.isFinite(titleMs)) return;
    this.settled = settled;
    const wanted = this.listing ? imageSubtitleWindow(this.listing, titleMs) : undefined;
    if (this.request && wanted === this.index && seekGeneration === this.seekGeneration) {
      if (settled && this.unavailableAtPlayhead) {
        const error = this.unavailableAtPlayhead;
        this.unavailableAtPlayhead = undefined;
        failed(error);
      }
      return;
    }
    this.stop();
    const controller = new AbortController();
    this.request = controller;
    this.index = wanted;
    this.seekGeneration = seekGeneration;
    return this.load(titleMs, controller.signal, available).catch(error => {
      if (controller.signal.aborted) return;
      if (!this.settled && error instanceof ImageSubtitleUnavailable) this.unavailableAtPlayhead = error;
      else failed(error);
    });
  }

  private async load(titleMs: number, signal: AbortSignal, available: (window: Window) => void) {
    const listing = this.listing ?? await this.source.describe(signal);
    signal.throwIfAborted();
    this.listing = listing;
    if (imageSubtitleFormat(listing.format) !== this.format) throw new Error('Unexpected image subtitle format');
    const index = imageSubtitleWindow(listing, titleMs);
    this.index = index;
    if (this.unavailableAhead?.index === index) throw this.unavailableAhead.error;
    const start = index * listing.windowDurationMs;
    const cached = [this.current, this.prefetched].find(item => item?.startMs === start);
    const current = cached ?? await this.readWindow(this.source, listing, index, signal, this.current);
    signal.throwIfAborted();
    this.current = current;
    available(current);

    const next = nextImageSubtitleWindow(listing, index);
    if (next === undefined || this.unavailableAhead?.index === next) return;
    let prefetched: Window;
    try {
      prefetched = this.prefetched?.startMs === current.endMs ? this.prefetched :
        await this.readWindow(this.source, listing, next, signal, current);
    } catch (error) {
      // A failure ahead of the playhead must not transcode video the client can still play.
      if (!signal.aborted && error instanceof ImageSubtitleUnavailable) this.unavailableAhead = { index: next, error };
      return;
    }
    signal.throwIfAborted();
    this.prefetched = prefetched;
    available(this.combine(current, prefetched));
  }
}

export class PgsSubtitlePlayback extends ImageSubtitlePlayback<PgsWindow> {
  constructor(source: ImageSubtitleSource) {
    super(source, 'pgs', readPgsWindow, (current, next) => ({
      startMs: current.startMs, endMs: next.endMs,
      displays: [...current.displays, ...next.displays.filter(display => display.titleMs >= current.endMs)],
    }));
  }
}

export class VobSubSubtitlePlayback extends ImageSubtitlePlayback<VobSubWindow> {
  constructor(source: ImageSubtitleSource) {
    super(source, 'vobsub', readVobSubWindow, (current, next) => ({ ...next, startMs: current.startMs }));
  }
}
