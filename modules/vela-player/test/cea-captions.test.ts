import { expect, test } from 'bun:test';
import { CeaDecoder } from '../web/engine/core/demux/cea-decoder';
import { captionPairs, type CaptionPair } from '../web/engine/core/demux/cea-sei';
import { fragmentCaptions, initFacts } from '../web/engine/init-codecs';
import { hlsCaptions } from '../web/engine/hls';

// AndroidX Media3 1.11.1, libraries/test_data/src/test/assets/media/mp4,
// fragmented_captions.mp4 and fragmented_captions_h265.mp4 (Apache-2.0).
// The browser fixture copies the original AVC SEI and adds a silent continuation
// without SEI, leaving enough time to inspect the cue in a whole-frame screenshot.
const fixtures: ['avc' | 'hevc', number][] = [
  ['avc', 1.889867],
  ['hevc', 1.935267],
];
test.each(fixtures)('decodes the CEA-608 caption from real %s fMP4 video samples', async (codec, time) => {
  const bytes = await Bun.file(new URL(`./fixtures/fragmented-cea-${codec}.mp4`, import.meta.url)).arrayBuffer();
  const track = initFacts(bytes)?.captionVideo;
  expect(track?.format).toEqual({ codec, lengthBytes: 4 });
  if (!track) throw new Error('Fixture has no caption-bearing video sample entry');
  const decoder = new CeaDecoder();
  const events = fragmentCaptions(bytes, track, 10)
    .flatMap(sample => decoder.push(sample.time, sample.pairs)).filter(event => event.text);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ codec: 'cea-608', service: 1, text: '♪MUSIC♪' });
  expect(events[0].time).toBeCloseTo(10 + time, 5);
  expect(captionPairs(Uint8Array.of(0, 0, 0, 255, 6, 4), track.format)).toEqual([]);
});

test('decodes real CEA-708 P16 text spanning two SEI NAL units', () => {
  // Length-prefixed AVC SEI from mtoczko's public CEA-708 P16 test stream,
  // segment 0_media_w1800408766_1.ts. No picture or audio bytes are needed.
  const samples = [
    '00000057060453b500314741393403d8ffff6c34fe8cfdfe9818fee432fe7029fe1997fe0000fe0e00fe9200fe0090fe0500fe3f91fe2a00fe1541fe2018fe0104fe2042fe2043fe2018fe0106fe2044fe2045fe2018fe0118ff80',
    '00000057060453b500314741393403d8fffe2046fe2047fe2048fe3c91fe2a00fe1520fe4920fe4a20fe4b20fe4c20fe1801fe4120fe4d20fe4e20fe1801fe4320fe4f20fed324fe88fefe8bfffa0000fa0000fa0000fa0000ff80',
  ];
  const decoder = new CeaDecoder();
  const events = samples.flatMap((sample, time) => decoder.push(
    time, captionPairs(Buffer.from(sample, 'hex'), { codec: 'avc', lengthBytes: 4 }),
  ));
  expect(events).toEqual([{
    codec: 'cea-708', service: 1, time: 1, text: 'A Ą B C Ć D E Ę F G H I J K L Ł M N Ń O Ó',
  }]);
});

function dtvcc(service: number, commands: number[]): CaptionPair[] {
  const payload = [(service << 5) | commands.length, ...commands];
  if (payload.length % 2 === 0) payload.push(0);
  const result = [{ type: 3, first: (payload.length + 1) / 2, second: payload[0] }];
  for (let index = 1; index < payload.length; index += 2)
    result.push({ type: 2, first: payload[index], second: payload[index + 1] });
  return result;
}

test('assembles a digital caption packet across samples and only emits visible service windows', () => {
  const decoder = new CeaDecoder();
  const defineVisibleWindow = [0x98, 0x20, 0, 0, 1, 20, 0];
  const packet = dtvcc(2, [...defineVisibleWindow, 0x48, 0x69]);
  expect(decoder.push(1, packet.slice(0, 2))).toEqual([]);
  expect(decoder.push(2, packet.slice(2))).toEqual([{ time: 2, text: 'Hi', codec: 'cea-708', service: 2 }]);
  expect(decoder.push(3, dtvcc(2, [0x8a, 1]))).toEqual([{ time: 3, text: '', codec: 'cea-708', service: 2 }]);
  expect(decoder.push(4, dtvcc(2, [0x89, 1]))).toEqual([{ time: 4, text: 'Hi', codec: 'cea-708', service: 2 }]);
});

test('associates declared languages and services with the selected HLS variant only', () => {
  const manifest = `#EXTM3U
#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="English, SDH",LANGUAGE="en",INSTREAM-ID="CC1"
#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="cc",NAME="French",LANGUAGE="fr",INSTREAM-ID="SERVICE9"
#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="External",LANGUAGE="en",URI="side.vtt"
#EXT-X-STREAM-INF:BANDWIDTH=10,CLOSED-CAPTIONS=NONE
audio.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=100,CLOSED-CAPTIONS="cc",SUBTITLES="subs"
film.m3u8
`;
  const base = 'https://media.example/session/master.m3u8';
  expect(hlsCaptions(manifest, base)).toEqual([]);
  expect(hlsCaptions(manifest, base, 'film.m3u8')).toEqual([
    { codec: 'cea-608', service: 1, name: 'English, SDH', language: 'en' },
    { codec: 'cea-708', service: 9, name: 'French', language: 'fr' },
  ]);
});
