import { expect, test } from 'bun:test';
import { parsePlaylist } from '../web/engine/hls';

const load = (path: string) => import(path);
const { AudioBuffer } = await load('../web/engine/audio');
const { SegmentPipeline } = await load('../web/engine/pipeline');

const origin = 'https://media.example.test';
const fullSegments = '#EXTINF:2,\nfirst.m4s\n#EXTINF:2,\nsecond.m4s\n#EXTINF:2,\nthird.m4s\n';
const header = '#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXT-X-MAP:URI="init.mp4"\n';
const bytes = new ArrayBuffer(1);
const ranges = (start: number, end: number) => ({ length: 1, start: () => start, end: () => end });

test('an early media timeout consumes the segment retry budget and retries', async () => {
  const pipeline = new SegmentPipeline({}, () => {}, () => {});
  let requests = 0;
  pipeline.fetchBytes = async () => {
    if (++requests === 1) throw new DOMException('Media request timed out', 'TimeoutError');
    return bytes;
  };
  await expect(pipeline.bytes(origin + '/index.m3u8', new AbortController().signal)).resolves.toBe(bytes);
  expect(pipeline.networkRetries).toBe(1);
  expect(pipeline.retrying).toBe(false);
});

test('a low-delay parts startup reports its seek landing while the playlist stays live', async () => {
  const terminal = new AbortController();
  const video = { currentTime: 0, buffered: ranges(0, 0), paused: true, readyState: 3 };
  const pipeline = new SegmentPipeline(video, () => {}, () => {});
  const playlist = parsePlaylist(header + fullSegments +
    '#EXT-X-SERVER-CONTROL:CAN-BLOCK-RELOAD=YES,PART-HOLD-BACK=1.5\n' +
    '#EXT-X-PART-INF:PART-TARGET=0.5\n' +
    '#EXT-X-PART:DURATION=0.5,URI="part.m4s",INDEPENDENT=YES\n',
    origin + '/live.m3u8');
  pipeline.buffer = video;
  pipeline.streamingAllowed = true;
  pipeline.liveWindowStart = 0;
  pipeline.bytes = async () => bytes;
  pipeline.append = async () => {};
  pipeline.playlist = async () => {
    terminal.abort();
    throw new Error('Requested a playlist reload before reporting the startup landing');
  };
  // Set the part onto its advertised timeline, without relying on a real decoder.
  const part = playlist.lowLatency!.parts[0]!;
  video.buffered = ranges(part.start, part.start + part.duration);
  let landed: number | undefined;
  await pipeline.runParts({}, playlist, undefined, part.start + 0.1, terminal.signal, () => {
    landed = video.currentTime;
    terminal.abort();
  });
  expect(landed).toBeCloseTo(part.start + 0.1);
});

test('a retained audio buffer can refill an earlier range after a track switch', async () => {
  class FakeBuffer extends EventTarget {
    buffered = ranges(0, 30);
    appendWindowStart = 0;
    appendBuffer() { this.dispatchEvent(new Event('updateend')); }
    remove(start: number, end: number) {
      if (start === 0) this.buffered = ranges(end, this.buffered.end());
      this.dispatchEvent(new Event('updateend'));
    }
  }
  const buffer = new FakeBuffer();
  const video = { currentTime: 1 };
  const track = (trackId: string) => ({ groupId: 'audio', trackId, mimeType: 'audio/mp4', url: origin + '/' + trackId + '/audio.m3u8' });
  const reads: string[] = [];
  const manifest = (header + fullSegments).replaceAll(':2', ':10');
  const audio = new AudioBuffer({ addSourceBuffer: () => buffer }, video, [track('first'), track('second')],
    async (url: string) => {
      reads.push(url);
      return url.endsWith('.m3u8') ? new TextEncoder().encode(manifest).buffer : bytes;
    }, () => true);
  const signal = new AbortController().signal;
  const playlist = parsePlaylist(manifest, origin + '/live.m3u8');
  await audio.start('audio', 'first', playlist, signal);
  await audio.fill(0, 30, playlist, signal);
  const selected = audio.select('second');
  await audio.applySelection(playlist, signal);
  await selected;
  expect(buffer.appendWindowStart).toBe(0);
  await audio.evict(6, signal);
  await audio.reposition(signal);
  reads.length = 0;
  await audio.fill(0, 10, playlist, signal);
  expect(reads).toContain(origin + '/second/first.m4s');
  expect(audio.trackId).toBe('second');
});
