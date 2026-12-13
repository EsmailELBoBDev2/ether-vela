import { expect, test } from 'bun:test';
import type { ImageSubtitleListing, PlaybackPlan } from '@vela/protocol/types';
import { ImageSubtitleFallback, ImageSubtitleSource, ImageSubtitleUnavailable, VobSubSubtitlePlayback, imageSubtitleFormat,
  imageSubtitleRetryMs, imageSubtitleTitleMs, imageSubtitleWindow, nextImageSubtitleWindow, readPgsWindow } from '../src/protocol/image-subtitles';
import { mediaPlan } from '../src/protocol/media';

const origin = 'http://mock';
const url = origin + '/sessions/media/s/g/subtitles/7.pgs?source=rev';
const listing = {
  format: 'pgs', trackId: '7', language: 'en', forced: true, default: false, width: 1920, height: 1080,
  canvasSource: 'subtitle', windowDurationMs: 30_000, durationMs: 65_000, windowCount: 3,
  windowUrlTemplate: url + '&window={window}', extension: 'sup', contentType: 'application/octet-stream',
  timestampOffsetMs: -10_000,
} satisfies ImageSubtitleListing;
const signal = () => new AbortController().signal;

test('indexes title time and prefetches only the immediate neighbour inside a known title', () => {
  expect([-100, 0, 29_999, 30_000, 65_000, 100_000].map(ms => imageSubtitleWindow(listing, ms)))
    .toEqual([0, 0, 0, 1, 2, 2]);
  expect([0, 1, 2].map(window => nextImageSubtitleWindow(listing, window))).toEqual([1, 2, undefined]);
  expect(nextImageSubtitleWindow({ ...listing, windowCount: 0 }, 50)).toBe(51);
});

test('maps source PTS to title time, including unsigned PGS clock wrap', () => {
  expect(imageSubtitleTitleMs(3_600_000, listing.timestampOffsetMs, 30_000)).toBe(30_000);
  expect(imageSubtitleTitleMs(45_000, -47_700_000, 20_000)).toBeCloseTo(22_358.844, 3);
  expect(imageSubtitleFormat('dvdsub')).toBe('vobsub');
});

test('does not change the receiver of the supplied fetch function', async () => {
  const source = new ImageSubtitleSource(url, '7', async function (this: unknown) {
    expect(this).toBeUndefined();
    return Response.json(listing);
  });
  expect((await source.describe(signal())).trackId).toBe('7');
});

test('a legacy unsupported delivery and a failed broker window share one burn-in attempt per track', () => {
  const fallback = new ImageSubtitleFallback();
  expect(fallback.takeUnsupported('7', false)).toBe(false);
  expect(fallback.takeUnsupported('7', true)).toBe(true);
  expect(fallback.take('7', true, new ImageSubtitleUnavailable())).toBe(false);
  expect(fallback.take('8', true, new ImageSubtitleUnavailable())).toBe(true);
  expect(fallback.takeUnsupported('8', true)).toBe(false);
});

test('VobSub replays the previous self-contained palette document and fetches only one window ahead', async () => {
  const windows: number[] = [];
  const listingURL = origin + '/sessions/media/s/g/subtitles/7.mks?source=rev';
  const source = new ImageSubtitleSource(listingURL, '7', async href => {
    const value = new URL(href).searchParams.get('window');
    if (value === null) return Response.json({ ...listing, format: 'dvdsub', extension: 'mks',
      windowUrlTemplate: listingURL + '&window={window}', windowCount: 4 });
    const index = Number(value);
    windows.push(index);
    const headers = new Headers();
    if (index > 0) headers.set('link', `<${listingURL}&window=${index - 1}>; rel=prev`);
    return index === 1 ? Response.json({ status: 'empty', window: index }, { headers }) :
      new Response(new Uint8Array([index]), { headers });
  });
  const playback = new VobSubSubtitlePlayback(source);
  const reported: number[][] = [];
  await playback.update(42_000, 1, window => reported.push(window.documents.map(file => file.index)),
    error => { throw error; });
  expect(windows).toEqual([1, 0, 2]);
  expect(reported).toEqual([[0], [0, 2]]);
});

test('retries a pending window with the server hint, then keeps an empty window as valid data', async () => {
  const reads: string[] = [];
  const waits: number[] = [];
  const source = new ImageSubtitleSource(url, '7', async (href, init) => {
    reads.push(href);
    expect(init.redirect).toBe('error');
    expect(init.credentials).toBe('omit');
    if (reads.length === 1) return Response.json(listing);
    if (reads.length === 2) return Response.json({ status: 'pending' }, { status: 202, headers: { 'Retry-After': '1' } });
    return Response.json({ status: 'empty', window: 1 });
  }, async ms => { waits.push(ms); });
  const manifest = await source.describe(signal());
  const result = await source.window(manifest, 1, signal());
  expect(result.bytes.length).toBe(0);
  expect(await source.window(manifest, 1, signal())).toBe(result);
  expect(reads).toEqual([url, url + '&window=1', url + '&window=1']);
  expect(waits).toEqual([1000]);
  expect(imageSubtitleRetryMs('2', 0)).toBe(2000);
  expect(imageSubtitleRetryMs('90', 1)).toBe(5000);
  expect(imageSubtitleRetryMs('1', 4)).toBeUndefined();
});

test('a bounded pending response does not trigger burn-in, but a matching 502 does once', async () => {
  let attempts = 0;
  const source = new ImageSubtitleSource(url, '7', async () => {
    attempts++;
    return Response.json({ status: 'pending' }, { status: 202 });
  }, async () => {});
  const fallback = new ImageSubtitleFallback();
  const pending = await source.window(listing, 1, signal()).catch(error => error);
  expect(attempts).toBe(5);
  expect(fallback.take('7', true, pending)).toBe(false);
  const failed = new ImageSubtitleSource(url, '7', async () =>
    Response.json({ code: 'subtitle_window_unavailable' }, { status: 502 }));
  const error = await failed.window(listing, 1, signal()).catch(error => error);
  expect(error).toBeInstanceOf(ImageSubtitleUnavailable);
  expect(fallback.take('7', false, error)).toBe(false);
  expect(fallback.take('7', true, error)).toBe(true);
  expect(fallback.take('7', true, error)).toBe(false);
  expect(fallback.take('8', true, error)).toBe(true);
});

test('refuses plans, window URLs and previous links outside the broker or the bound grant', async () => {
  const plan = {
    paths: [], audioTracks: [], subtitleTracks: [
      { id: '7', delivery: { kind: 'external', format: 'dvdsub', url: '/sessions/media/s/g/subtitles/7.vobsub?source=r' } },
    ],
  } as unknown as PlaybackPlan;
  expect(mediaPlan(plan, origin).subtitleTracks[0]?.delivery).toHaveProperty('url',
    origin + '/sessions/media/s/g/subtitles/7.vobsub?source=r');
  for (const path of ['http://other/sessions/media/s/g', '/vela/v0/subtitles', '/sessions/media/s/%2e%2e/%2e%2e/%2e%2e/private']) {
    const track = plan.subtitleTracks[0]!;
    expect(() => mediaPlan({ ...plan, subtitleTracks: [{ ...track,
      delivery: { kind: 'external', format: 'pgs', url: path } }] }, origin)).toThrow();
  }
  const source = new ImageSubtitleSource(url, '7', async () =>
    Response.json({ status: 'empty', window: 1 }, {
      headers: { Link: '<' + url.replace('/s/g/', '/s/wrong/') + '&window=0>; rel=prev' },
    }));
  await expect(source.window(listing, 1, signal())).rejects.toThrow('Invalid previous');
  await expect(source.window({ ...listing, windowUrlTemplate: url.replace('rev', 'other') + '&window={window}' },
    1, signal())).rejects.toThrow('Invalid image subtitle window URL');
});

test('reads a dvdsub listing and preserves the Matroska bytes for a host decoder', async () => {
  const dvdURL = url.replace('.pgs', '.vobsub');
  const mks = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3]);
  const read = new ImageSubtitleSource(dvdURL, '7', async href => href === dvdURL
    ? Response.json({ ...listing, format: 'dvdsub', extension: 'mks', contentType: 'video/x-matroska',
      windowUrlTemplate: dvdURL + '&window={window}' })
    : new Response(mks, { headers: { 'Content-Type': 'video/x-matroska' } }));
  const described = await read.describe(signal());
  expect(described.extension).toBe('mks');
  expect((await read.window(described, 0, signal())).bytes).toEqual(mks);
  expect((await read.window(described, -1, signal())).bytes).toEqual(mks);
  await expect(read.window(described, -2, signal())).rejects.toThrow('outside the title');
  await expect(read.window(described, described.windowCount, signal())).rejects.toThrow('outside the title');
});

function display(ms: number, state: number, assets = false, objectId = 1): number[] {
  const packet = (type: number, payload: number[]) => {
    const pts = (ms - listing.timestampOffsetMs) * 90;
    return [0x50, 0x47, pts >>> 24, (pts >>> 16) & 255, (pts >>> 8) & 255, pts & 255,
      0, 0, 0, 0, type, payload.length >>> 8, payload.length & 255, ...payload];
  };
  return [
    ...packet(0x16, [7, 128, 4, 56, 0, 0, 0, state, 0, 0, 1, 0, objectId, 0, 0, 0, 20, 0, 30]),
    ...(assets ? [
      ...packet(0x14, [0, 0, 1, 235, 128, 128, 255]),
      ...packet(0x15, [0, 1, 0, 0xc0, 0, 0, 7, 0, 1, 0, 1, 1, 0, 0]),
    ] : []),
    ...packet(0x80, []),
  ];
}

function replaySource(windows: Map<number, { bytes?: number[]; prev?: boolean }>, requests: number[] = []) {
  return new ImageSubtitleSource(url, '7', async href => {
    const index = Number(new URL(href).searchParams.get('window'));
    requests.push(index);
    const data = windows.get(index)!;
    const headers = new Headers();
    if (data.prev) headers.set('Link', `<${url}&window=${index - 1}>; rel=prev`);
    return data.bytes?.length ? new Response(Uint8Array.from(data.bytes), { headers }) :
      Response.json({ status: 'empty', window: index }, { headers });
  });
}

test('replays the whole previous chain through empty windows and deduplicates overlap', async () => {
  const reads: number[] = [];
  const epoch = display(28_000, 0x80, true);
  const normal = display(61_000, 0);
  const source = replaySource(new Map([
    [0, { bytes: epoch }], [1, { prev: true }], [2, { bytes: [...epoch, ...normal, ...normal], prev: true }],
  ]), reads);
  const window = await readPgsWindow(source, listing, 2, signal());
  expect(reads).toEqual([2, 1, 0]);
  expect(window.displays.map(set => set.titleMs)).toEqual([28_000, 61_000]);
  const [epochBytes, normalBytes] = window.displays.map(set => Buffer.from(set.segments, 'base64'));
  expect(normalBytes![10]).toBe(0);
  expect(epochBytes![10]).toBe(0x80);
  // Media3 receives the same restored palette and object after the 22-byte PCS.
  expect(normalBytes!.subarray(22)).toEqual(epochBytes!.subarray(22));
  expect(normalBytes!.subarray(22).length).toBeGreaterThan(3);
});

test('an epoch present in replay takes precedence over an older acquisition point', async () => {
  const source = replaySource(new Map([
    [0, { bytes: display(28_000, 0x40, true) }],
    [1, { bytes: [...display(31_000, 0), ...display(32_000, 0x80, true)], prev: true }],
  ]));
  const window = await readPgsWindow(source, listing, 1, signal());
  expect(window.displays.map(set => set.titleMs)).toEqual([32_000]);
});

test('acquires only when an acquisition point appears without epoch start and rejects unknown objects', async () => {
  const source = replaySource(new Map([
    [-1, { bytes: display(-1000, 0, true) }],
    [0, { bytes: [...display(1000, 0), ...display(2000, 0x40, true), ...display(3000, 0), ...display(4000, 0, false, 2)], prev: true }],
  ]));
  const window = await readPgsWindow(source, listing, 0, signal());
  expect(window.displays.map(set => set.titleMs)).toEqual([2000, 3000, 4000]);
  expect(window.displays[1]?.segments).not.toBe('');
  expect(window.displays[2]?.segments).toBe('');
});

test('an empty earliest window and Normal-only preroll stay blank until an acquisition arrives', async () => {
  const source = replaySource(new Map([
    [-1, {}], [0, { bytes: display(1000, 0, true), prev: true }],
    [1, { bytes: display(31_000, 0x40, true), prev: true }],
  ]));
  const first = await readPgsWindow(source, listing, 0, signal());
  expect(first.displays).toEqual([]);
  const next = await readPgsWindow(source, listing, 1, signal(), first);
  expect(next.displays.map(set => set.titleMs)).toEqual([31_000]);
});

test('an independently decodable window starts at its leading epoch without a previous read', async () => {
  const reads: number[] = [];
  const source = replaySource(new Map([[2, { bytes: [...display(58_000, 0x80, true), ...display(61_000, 0)] }]]), reads);
  const window = await readPgsWindow(source, listing, 2, signal());
  expect(reads).toEqual([2]);
  expect(window.displays.map(set => set.titleMs)).toEqual([58_000, 61_000]);
});

test('a pending response without links does not end the previous chain', async () => {
  const reads: number[] = [];
  const serving = replaySource(new Map([[1, { prev: true }], [0, { bytes: display(28_000, 0x80, true) }]]), reads);
  let pending = true;
  const source = new ImageSubtitleSource(url, '7', async (href, init) => {
    if (pending) {
      pending = false;
      return Response.json({ status: 'pending' }, { status: 202, headers: { 'Retry-After': '1' } });
    }
    const window = await serving.window(listing, Number(new URL(href).searchParams.get('window')), init.signal!);
    const headers = new Headers();
    if (window.previous !== undefined) headers.set('Link', `<${url}&window=${window.previous}>; rel=prev`);
    return window.bytes.length ? new Response(Uint8Array.from(window.bytes), { headers }) :
      Response.json({ status: 'empty', window: window.index }, { headers });
  }, async () => {});
  expect((await readPgsWindow(source, listing, 1, signal())).displays.map(set => set.titleMs)).toEqual([28_000]);
  expect(reads).toEqual([1, 0]);
});
