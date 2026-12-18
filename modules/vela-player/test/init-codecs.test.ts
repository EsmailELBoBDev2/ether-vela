import { expect, test } from 'bun:test';
import { fragmentStart, initFacts } from '../web/engine/init-codecs';

// Small ISO BMFF builders: just the fields the reader looks at, laid out as a muxer writes them.
const u8 = (...bytes: number[]) => Uint8Array.from(bytes);
const u16 = (n: number) => u8(n >> 8, n & 0xff);
const u32 = (n: number) => u8(n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
const zeros = (n: number) => new Uint8Array(n);
function join(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
const box = (type: string, ...body: Uint8Array[]) => {
  const content = join(...body);
  return join(u32(content.length + 8), new TextEncoder().encode(type), content);
};
const full = (type: string, version: number, ...body: Uint8Array[]) => box(type, u8(version, 0, 0, 0), ...body);

function trak(id: number, handler: 'vide' | 'soun', timescale: number, entry: Uint8Array) {
  return box(
    'trak',
    full('tkhd', 0, u32(0), u32(0), u32(id), zeros(68)),
    box(
      'mdia',
      full('mdhd', 0, u32(0), u32(0), u32(timescale), u32(0), zeros(4)),
      full('hdlr', 0, u32(0), new TextEncoder().encode(handler), zeros(13)),
      box('minf', box('stbl', full('stsd', 0, u32(1), entry))),
    ),
  );
}
const visual = (type: string, config: Uint8Array) => box(type, zeros(78), config);
const audio = (type: string, ...config: Uint8Array[]) => box(type, zeros(28), ...config);
// esds: ES_Descriptor > DecoderConfigDescriptor (AAC, object type 0x40) > DecoderSpecificInfo (AOT 2 or 5).
const esds = (audioObjectType: number) =>
  full(
    'esds',
    0,
    u8(3, 25, 0, 1, 0),
    u8(4, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
    u8(5, 2, (audioObjectType << 3) | 1, 0x90),
    u8(6, 1, 2),
  );
const init = (...traks: Uint8Array[]) => join(box('ftyp', new TextEncoder().encode('isom'), u32(0)), box('moov', ...traks)).buffer;

test("Ether's live init: H.264 High 3.1 and AAC-LC, with each track's timescale", () => {
  const facts = initFacts(
    init(trak(1, 'vide', 90000, visual('avc1', box('avcC', u8(1, 0x64, 0x00, 0x1f, 0xff)))), trak(2, 'soun', 48000, audio('mp4a', esds(2)))),
  );
  expect(facts?.mime).toBe('video/mp4; codecs="avc1.64001F,mp4a.40.2"');
  expect([...facts!.timescales]).toEqual([[1, 90000], [2, 48000]]);
});

test('HEVC, AV1 and VP9 sample entries give their RFC 6381 strings', () => {
  // HEVC Main, compatibility flags 0x60000000 (written bit-reversed), level 3.1, progressive source.
  const hvcC = box('hvcC', u8(1, 0x01), u32(0x60000000), u8(0x90, 0, 0, 0, 0, 0), u8(93));
  expect(initFacts(init(trak(1, 'vide', 24000, visual('hvc1', hvcC))))?.mime).toBe('video/mp4; codecs="hvc1.1.6.L93.90"');
  // AV1 Main, level 5, Main tier, 10-bit.
  const av1C = box('av1C', u8(0x81, (0 << 5) | 8, 0x40, 0));
  expect(initFacts(init(trak(1, 'vide', 24000, visual('av01', av1C))))?.mime).toBe('video/mp4; codecs="av01.0.08M.10"');
  const vpcC = full('vpcC', 1, u8(2, 31, 10 << 4), zeros(5));
  expect(initFacts(init(trak(1, 'vide', 24000, visual('vp09', vpcC))))?.mime).toBe('video/mp4; codecs="vp09.02.31.10"');
});

test('audio-only, HE-AAC and the named audio codecs', () => {
  expect(initFacts(init(trak(1, 'soun', 44100, audio('mp4a', esds(5)))))?.mime).toBe('audio/mp4; codecs="mp4a.40.5"');
  expect(initFacts(init(trak(1, 'soun', 48000, audio('ec-3'))))?.mime).toBe('audio/mp4; codecs="ec-3"');
  expect(initFacts(init(trak(1, 'soun', 48000, audio('Opus'))))?.mime).toBe('audio/mp4; codecs="opus"');
});

test('an encrypted, codec-less or truncated init is unreadable, not guessed', () => {
  expect(initFacts(init(trak(1, 'vide', 90000, visual('encv', box('sinf')))))).toBeNull();
  expect(initFacts(init(trak(1, 'vide', 90000, visual('avc1', box('free')))))).toBeNull();
  expect(initFacts(box('ftyp', zeros(8)).buffer)).toBeNull();
  const whole = new Uint8Array(init(trak(1, 'vide', 90000, visual('avc1', box('avcC', u8(1, 0x64, 0, 0x1f))))));
  expect(initFacts(whole.slice(0, whole.length - 20).buffer)).toBeNull();
});

test("a fragment's start is its first track's tfdt in that track's timescale", () => {
  const timescales = new Map([[1, 90000], [2, 48000]]);
  const traf = (id: number, version: 0 | 1, time: number) =>
    box('traf', full('tfhd', 0, u32(id)), full('tfdt', version, ...(version ? [u32(Math.floor(time / 2 ** 32)), u32(time >>> 0)] : [u32(time)])));
  const segment = (...trafs: Uint8Array[]) => join(box('styp', zeros(8)), box('moof', full('mfhd', 0, u32(1)), ...trafs), box('mdat', zeros(4))).buffer;
  expect(fragmentStart(segment(traf(1, 0, 900000), traf(2, 0, 480000)), timescales)).toBe(10);
  // 64-bit decode times (a long-running live encoder).
  expect(fragmentStart(segment(traf(1, 1, 90000 * 100000)), timescales)).toBe(100000);
  expect(fragmentStart(segment(traf(3, 0, 1)), timescales)).toBeNull();
  expect(fragmentStart(box('mdat').buffer, timescales)).toBeNull();
});

test.each(['copy', 'invalid init', 'playlist failure', 'changeType rejected'])('MSE encoder to copy boundary with %s', async scenario => {
  const { SegmentPipeline } = await import('../web/engine/pipeline');
  const trace: string[] = [];
  const video = Object.assign(new EventTarget(), { ownerDocument: new EventTarget(), currentTime: 0,
    readyState: 3, paused: false, playbackRate: 1, buffered: { length: 0 } });
  const encoderInit = init(trak(1, 'vide', 90000, visual('avc1', box('avcC', u8(1, 100, 0, 31)))));
  const copyInit = scenario === 'invalid init' ? zeros(8).buffer
    : init(trak(2, 'vide', 1000, visual('avc1', box('avcC', u8(1, 100, 0, 51)))));
  const fragment = box('moof', box('traf', full('tfhd', 0, u32(2)), full('tfdt', 0, u32(0)))).buffer;
  const buffer = { timestampOffset: 0, changeType(mime: string) {
    if (scenario === 'changeType rejected') throw new DOMException('unsupported', 'NotSupportedError');
    trace.push(mime);
  } };
  class Media extends EventTarget {
    static isTypeSupported() { return true; }
    constructor() { super(); queueMicrotask(() => this.dispatchEvent(new Event('sourceopen'))); }
    addSourceBuffer() { return buffer; }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'MediaSource');
  const create = URL.createObjectURL;
  const lifetime = new AbortController();
  try {
    Object.defineProperty(globalThis, 'MediaSource', { value: Media, configurable: true });
    URL.createObjectURL = () => 'blob:test';
    const pipeline = new SegmentPipeline(video as unknown as HTMLVideoElement, r => trace.push(r.id), () => {});
    pipeline.adaptiveVod = true;
    pipeline.openingBudget = 4e6;
    const base = { mime: 'video/mp4; codecs="avc1.64001f"', codec: 'h264', url: '/playlist' };
    const encoder = { ...base, id: 'encoder', bandwidth: 4e6, copyRung: false };
    const copy = { ...base, id: 'copy', bandwidth: 25e6, copyRung: true };
    const fake = pipeline as any;
    fake.playlist = async ({ id }: { id: string }) => {
      if (id === 'copy' && scenario === 'playlist failure') throw new Error('upgrade unavailable');
      return { ended: true, targetDuration: 4, segments: [0, 1].map(sequence => ({
        sequence, start: sequence * 4, duration: 4, init: id, url: id + sequence,
      })) };
    };
    fake.bytes = async (url: string) => {
      trace.push(url);
      return url === 'copy' ? copyInit : url === 'encoder' ? encoderInit : fragment;
    };
    fake.append = async (bytes: ArrayBuffer) => {
      if (bytes === fragment) trace.push('offset ' + buffer.timestampOffset);
    };
    pipeline.bandwidth.vod = () => ({ latest: 400e6, first: trace.includes('encoder0') ? 260e6 : 0,
      sustained: 260e6, downgrade: 260e6,
      usefulBodies: trace.length > 1 ? 2 : 0, legacyUhdBudget: 0 });
    await pipeline.run([encoder, copy], 0, false, lifetime.signal);
    expect(trace.slice(0, 4)).toEqual(['encoder', 'encoder', 'encoder0', 'offset 0']);
    if (scenario === 'copy') {
      expect(trace.slice(4)).toEqual(['copy', 'video/mp4; codecs="avc1.640033"', 'copy', 'copy1', 'offset 4']);
    } else {
      expect(trace.slice(-2)).toEqual(['encoder1', 'offset 0']);
      expect(pipeline.current?.id).toBe('encoder');
    }
  } finally {
    lifetime.abort();
    URL.createObjectURL = create;
    if (original) Object.defineProperty(globalThis, 'MediaSource', original);
    else Reflect.deleteProperty(globalThis, 'MediaSource');
  }
});

test.each(['zero', 'title', 'reset per segment', 'unsupported init'])('seed climb to 1080p at the forward boundary with %s', async clock => {
  const { SegmentPipeline } = await import('../web/engine/pipeline');
  const origin = 480;
  const appended: Array<[string, number]> = [];
  const ranges = {
    get length() { return appended.length ? 1 : 0; },
    start: () => origin, end: () => appended.at(-1)![1] + 4,
  };
  const video = Object.assign(new EventTarget(), { ownerDocument: new EventTarget(), currentTime: origin,
    readyState: 4, paused: false, playbackRate: 1, buffered: ranges });
  const lowInit = init(trak(1, 'vide', 90000, visual('avc1', box('avcC', u8(1, 100, 0, 31)))));
  const highInit = init(trak(2, 'vide', 1000, visual('avc1', box('avcC', u8(1, 100, 0, 40)))));
  const base = { mime: initFacts(lowInit)!.mime, codec: 'h264', copyRung: false, encodeSpeed: 5, url: '/playlist' };
  const low = { ...base, id: '720', height: 720, bandwidth: 5e6 };
  const high = { ...base, id: '1080', height: 1080, bandwidth: 12e6 };
  let mime = base.mime;
  let active = lowInit;
  class Buffer extends EventTarget {
    buffered = ranges;
    timestampOffset = 0;
    changeType(type: string) { mime = type; }
    appendBuffer(bytes: ArrayBuffer) {
      if (bytes === lowInit || bytes === highInit) {
        if (mime !== initFacts(bytes)!.mime) {
          this.dispatchEvent(new Event('error'));
          return;
        }
        active = bytes;
      } else {
        const time = fragmentStart(bytes, initFacts(active)!.timescales)! + this.timestampOffset;
        appended.push([active === highInit ? high.id : low.id, time]);
      }
      this.dispatchEvent(new Event('updateend'));
    }
  }
  class Media extends EventTarget {
    static isTypeSupported(type: string) {
      return clock !== 'unsupported init' || type !== initFacts(highInit)!.mime;
    }
    constructor() { super(); queueMicrotask(() => this.dispatchEvent(new Event('sourceopen'))); }
    addSourceBuffer() { return new Buffer(); }
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'MediaSource');
  const create = URL.createObjectURL;
  const lifetime = new AbortController();
  try {
    Object.defineProperty(globalThis, 'MediaSource', { value: Media, configurable: true });
    URL.createObjectURL = () => 'blob:test';
    const pipeline = new SegmentPipeline(video as unknown as HTMLVideoElement, () => {}, () => {});
    pipeline.adaptiveVod = true;
    pipeline.openingBudget = 10e6;
    pipeline.timelineOriginSeconds = origin;
    const fake = pipeline as any;
    fake.playlist = async ({ id }: { id: string }) => ({
      ended: true, targetDuration: 4, segments: Array.from({ length: 7 }, (_, sequence) => ({
        sequence, start: sequence * 4, duration: 4, init: id, url: id + '/' + sequence,
      })),
    });
    fake.bytes = async (url: string) => {
      if (url === low.id) return lowInit;
      if (url === high.id) return highInit;
      const [id, seq] = url.split('/');
      const seconds = id === low.id ? Number(seq) * 4 : clock === 'title' ? origin + Number(seq) * 4
        : clock === 'zero' ? (Number(seq) - 4) * 4 : 0;
      return box('moof', box('traf', full('tfhd', 0, u32(id === low.id ? 1 : 2)),
        full('tfdt', 0, u32(seconds * (id === low.id ? 90000 : 1000))))).buffer;
    };
    pipeline.bandwidth.vod = () => ({ latest: 40e6, first: appended.length >= 4 ? 30e6 : 0,
      sustained: 30e6, downgrade: 30e6, usefulBodies: 3, legacyUhdBudget: 0 });
    await pipeline.run([low, high], origin, false, lifetime.signal);
    if (clock === 'unsupported init') {
      expect(appended).toEqual(Array.from({ length: 7 }, (_, i) => ['720', origin + i * 4]));
      expect(pipeline.current?.id).toBe(low.id);
      return;
    }
    expect(pipeline.lastAbrChoice?.id).toBe(high.id);
    expect(pipeline.lastAppended).toEqual({ sequence: 6, rendition: high.id, start: 504,
      timestampOffset: clock === 'title' ? 0 : clock === 'zero' ? 496 : 504 });
    expect(appended).toEqual([['720', 480], ['720', 484], ['720', 488], ['720', 492],
      ['1080', 496], ['1080', 500], ['1080', 504]]);
    expect(mime).toBe(initFacts(highInit)!.mime);
  } finally {
    lifetime.abort();
    URL.createObjectURL = create;
    if (original) Object.defineProperty(globalThis, 'MediaSource', original);
    else Reflect.deleteProperty(globalThis, 'MediaSource');
  }
});
