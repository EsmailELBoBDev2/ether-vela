import { expect, test } from 'bun:test';
import { defaultHlsVariant, parsePlaylist, playlistWindowStart, shiftPlaylist } from '../web/engine/hls';
import { nativeMediaPlaylist } from '../web/engine/native-hls';
import { masterRenditions, readAdaptiveMaster } from '../web/engine/adaptive-master';

const base = 'http://192.168.68.65:32550/sessions/media/S/G/live/index.m3u8';

const auto = new URL('../master.m3u8?start=opening&maxBitrate=40000000&tag=a%20b&tag=a+b', base).href;
const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=6000000,VIDEO-RANGE=PQ\n720/index.m3u8?tag=a%2Bb\n' +
  '#EXT-X-STREAM-INF:BANDWIDTH=29000000,VIDEO-RANGE=PQ\n2160/index.m3u8\n';

test('a sliding MSE playlist selects the rewind segment using its own response anchor', () => {
  const list = parsePlaylist([
    '#EXTM3U', '#EXT-X-TARGETDURATION:4', '#EXT-X-MEDIA-SEQUENCE:165', '#EXT-X-MAP:URI="init.mp4"',
    '#EXTINF:4.000,', 'segment-165.m4s', '#EXTINF:4.000,', 'segment-166.m4s',
  ].join('\n'), base);
  const previousPlanStart = 656;
  const previousHeaders = new Headers({
    'X-Ether-Live-Media-Sequence': '164', 'X-Ether-Live-Window-Start': String(previousPlanStart),
  });
  expect(playlistWindowStart(list, previousHeaders)).toBeUndefined();

  const headers = new Headers({
    'X-Ether-Live-Media-Sequence': '165', 'X-Ether-Live-Window-Start': '660',
  });
  shiftPlaylist(list, playlistWindowStart(list, headers) ?? previousPlanStart);
  const requested = 662;
  const segment = list.segments.find(s => s.start + s.duration > requested);
  expect(segment?.sequence).toBe(165);
  expect(segment?.start).toBe(660);
});

test('native adaptive HLS keeps the exact master URL and lets native ABR select its media playlist', async () => {
  const fetched: string[] = [];
  const attached = await nativeMediaPlaylist(auto, new AbortController().signal, 0, async input => {
    fetched.push(String(input));
    return new Response(master);
  }, true);
  expect(fetched).toEqual([auto]);
  expect(attached).toEqual({ url: auto, duration: null });
});

test('a single HDR master remains attached so native HLS sees its declared range', async () => {
  const hdr = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=29000000,CODECS="hvc1.2.4.L153.90",VIDEO-RANGE=PQ\n2160/index.m3u8\n';
  expect(await nativeMediaPlaylist(auto, new AbortController().signal, 0, async () => new Response(hdr)))
    .toEqual({ url: auto, duration: null });
});

test('browser-managed ABR honours the master query, order and eligibility without pinning the first rung', async () => {
  const fetched: string[] = [];
  const variants = await readAdaptiveMaster(auto, new AbortController().signal, async input => {
    fetched.push(String(input));
    return new Response(master);
  });
  const offers = ['2160', '1080-sdr', '720'].map(id => ({
    id, url: new URL(id + '/index.m3u8', auto).href, bandwidth: 10_000_000, mime: 'video/mp4',
  }));
  expect(fetched).toEqual([auto]);
  expect(masterRenditions(variants, offers).map(({ id, url }) => [id, url])).toEqual([
    ['720', new URL('720/index.m3u8?tag=a%2Bb', auto).href],
    ['2160', new URL('2160/index.m3u8', auto).href],
  ]);
});

test('master speed stays attached to its own rendition after filtering', async () => {
  const variants = await readAdaptiveMaster(auto, new AbortController().signal, async () => new Response(
    '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=700000,X-ETHER-SPEED=2.4\n720/index.m3u8\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=900000,X-ETHER-SPEED=0.8\n2160/index.m3u8\n',
  ));
  const [supported] = masterRenditions(variants, [{
    id: '2160', bandwidth: 900000, mime: 'video/mp4', url: new URL('2160/index.m3u8', auto).href,
  }]);
  expect(supported.encodeSpeed).toBe(0.8);
});

test('native HLS preserves a single-variant caption master without enabling ABR', async () => {
  const variant = new URL('v/index.m3u8', base).href;
  const caption = '#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="English",INSTREAM-ID="CC1"';
  const oneRung = `#EXTM3U\n${caption}\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,CLOSED-CAPTIONS="cc"\nv/index.m3u8\n`;
  const attach = (master: string) => nativeMediaPlaylist(base, new AbortController().signal, 0, async input => {
    const url = String(input);
    const response = new Response(url === base ? master : '#EXTM3U\n#EXTINF:4,\nseg.m4s\n#EXT-X-ENDLIST\n');
    Object.defineProperty(response, 'url', { value: url });
    return response;
  });
  expect(await attach(oneRung)).toEqual({ url: base, duration: null });
  expect(await attach(oneRung + '#EXT-X-STREAM-INF:BANDWIDTH=900000,CLOSED-CAPTIONS="cc"\nother.m3u8\n'))
    .toEqual({ url: variant, duration: 4 });
  await expect(attach(oneRung.replace('v/index.m3u8', 'https://different.example/index.m3u8')))
    .rejects.toThrow('HLS variant outside broker origin');
});

test("Ether's live playlist (a discontinuity sequence, a start offset, programme dates) is the pipeline's", () => {
  const list = parsePlaylist(
    [
      '#EXTM3U',
      '#EXT-X-VERSION:7',
      '#EXT-X-TARGETDURATION:5',
      '#EXT-X-START:TIME-OFFSET=-5.000,PRECISE=NO',
      '#EXT-X-MEDIA-SEQUENCE:0',
      '#EXT-X-DISCONTINUITY-SEQUENCE:0',
      '#EXT-X-MAP:URI="resource/om-24a4.mp4?X-Ether-Stream-Token=T"',
      '#EXT-X-PROGRAM-DATE-TIME:2026-11-24T04:13:04.692Z',
      '#EXTINF:5.000000000,',
      'relay/0.m4s?X-Ether-Stream-Token=T',
      '#EXTINF:5.000000000,',
      'relay/1.m4s?X-Ether-Stream-Token=T',
    ].join('\n'),
    base,
  );
  expect(list.segments.map((s) => [s.sequence, s.start, s.discontinuity])).toEqual([[0, 0, false], [1, 5, false]]);
  expect(list.segments[0].init).toBe('http://192.168.68.65:32550/sessions/media/S/G/live/resource/om-24a4.mp4?X-Ether-Stream-Token=T');
  expect(list.ended).toBe(false);
});

test('a discontinuity marks the segment after it, with its new initialization', () => {
  const list = parsePlaylist(
    ['#EXTM3U', '#EXT-X-TARGETDURATION:4', '#EXT-X-MAP:URI="a.mp4"', '#EXTINF:4,', '0.m4s',
      '#EXT-X-DISCONTINUITY', '#EXT-X-MAP:URI="b.mp4"', '#EXTINF:4,', '1.m4s', '#EXTINF:4,', '2.m4s'].join('\n'),
    base,
  );
  expect(list.segments.map((s) => s.discontinuity)).toEqual([false, true, false]);
  expect(list.segments.map((s) => s.init.split('/').at(-1))).toEqual(['a.mp4', 'b.mp4', 'b.mp4']);
});

test('a Plex HLS master resolves its default variant relative to the master', () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=12768000,CODECS="avc1.640028,ec-3"',
    'session/vela-id/base/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=1800000,CODECS="avc1.64001e,ec-3"',
    'session/vela-id/low/index.m3u8',
  ].join('\r\n');
  const origin = 'https://lab.example';
  const variant = defaultHlsVariant(master, `${origin}/video/:/transcode/universal/start.m3u8?session=vela-id`);
  expect(variant).toBe(`${origin}/video/:/transcode/universal/session/vela-id/base/index.m3u8`);
  const media = '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:4,\n0.m4s';
  expect(defaultHlsVariant(media, variant!)).toBeUndefined();
  expect(parsePlaylist(media, variant!).segments[0].init).toBe(`${origin}/video/:/transcode/universal/session/vela-id/base/init.mp4`);
});

test('master resolution rejects a missing URI and an off-origin variant', () => {
  const stream = '#EXT-X-STREAM-INF:BANDWIDTH=1';
  expect(() => defaultHlsVariant(`#EXTM3U\n${stream}\n${stream}\nnext.m3u8`, base)).toThrow('HLS default variant is missing');
  expect(() => defaultHlsVariant(`#EXTM3U\n${stream}\nhttps://other.example/media.m3u8`, base)).toThrow('HLS variant outside broker origin');
});

test('the fMP4 media parser rejects master, encrypted, byte-range and TS playlists', () => {
  const media = (...lines: string[]) => ['#EXTM3U', '#EXT-X-TARGETDURATION:4', ...lines].join('\n');
  expect(() => parsePlaylist(media('#EXT-X-STREAM-INF:BANDWIDTH=1', 'v.m3u8'), base)).toThrow();
  expect(() => parsePlaylist(media('#EXT-X-KEY:METHOD=AES-128,URI="k"', '#EXT-X-MAP:URI="a.mp4"', '#EXTINF:4,', '0.m4s'), base)).toThrow();
  expect(() => parsePlaylist(media('#EXT-X-MAP:URI="a.mp4"', '#EXT-X-BYTERANGE:10@0', '#EXTINF:4,', '0.m4s'), base)).toThrow();
  expect(() => parsePlaylist(media('#EXTINF:4,', '0.ts'), base)).toThrow();
  // A key of METHOD=NONE is clear media.
  expect(parsePlaylist(media('#EXT-X-KEY:METHOD=NONE', '#EXT-X-MAP:URI="a.mp4"', '#EXTINF:4,', '0.m4s'), base).segments).toHaveLength(1);
});

test('native HLS keeps a compatible DV declaration and leaves mixed ABR ladders ambiguous', async () => {
  const dolby = '#EXTM3U\n#EXT-X-STREAM-INF:CODECS="hvc1.2.4.L153",SUPPLEMENTAL-CODECS="dvh1.08.06/db1p"\ndv.m3u8\n';
  const signal = new AbortController().signal;
  expect(await nativeMediaPlaylist(auto, signal, 0, async () => new Response(dolby))).toEqual({
    url: auto, duration: null, dolbyVision: { dvProfile: 8, dvLevel: 6, dvBlSignalCompatibilityId: 1 },
  });
  const mixed = dolby + '#EXT-X-STREAM-INF:CODECS="hvc1.2.4.L153",VIDEO-RANGE=PQ\nbase.m3u8\n';
  expect(await nativeMediaPlaylist(auto, signal, 0, async () => new Response(mixed), true))
    .toEqual({ url: auto, duration: null });
});
