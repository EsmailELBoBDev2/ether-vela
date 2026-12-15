import type { ImageSubtitleListing, PlaybackPlan } from '@vela/protocol/types';

export const IMAGE_SUBTITLE_RESOURCE = 'subtitles/7.pgs';
const TRACK = '7';

export function imageSubtitleTrack(plan: PlaybackPlan, base: string, acceptsPgs: boolean, selectByDefault = true) {
  plan.subtitleTracks.push({
    id: TRACK, kind: 'subtitle', name: 'English · signs and songs', language: 'en', codec: 'pgs', streamIndex: 7,
    forced: true, default: true, delivery: acceptsPgs
      ? { kind: 'external', format: 'pgs', url: `${base}/${IMAGE_SUBTITLE_RESOURCE}?source=mock-pgs`, canBurnIn: true }
      : { kind: 'burn-in' },
  });
  if (selectByDefault && plan.selectedSubtitleTrackId == null) plan.selectedSubtitleTrackId = TRACK;
  if (!acceptsPgs && plan.selectedSubtitleTrackId === TRACK && plan.paths.some(path => path.id === 'transcode')) {
    plan.selectedPathId = 'transcode';
  }
}

function packet(ms: number, type: number, payload: number[]): Uint8Array {
  const bytes = new Uint8Array(13 + payload.length);
  const header = new DataView(bytes.buffer);
  header.setUint16(0, 0x5047);
  header.setUint32(2, ms * 90);
  header.setUint32(6, ms * 90);
  header.setUint8(10, type);
  header.setUint16(11, payload.length);
  bytes.set(payload, 13);
  return bytes;
}

const word = (value: number) => [value >> 8, value & 0xff];

/** An authored 320x16 bar on a 1920x1080 canvas, near the bottom unless placed elsewhere. */
export function imageSubtitleWindow(show: boolean, at = { x: 800, y: 1000 }) {
  const ms = show ? 33_000 : 69_000; // title times 28s and 64s
  const composition = [0x07, 0x80, 0x04, 0x38, 0x10, 0, +!show, show ? 0x80 : 0, 0, 0, +show];
  if (show) composition.push(0, 1, 0, 0x40, ...word(at.x), ...word(at.y));
  const parts = [packet(ms, 0x16, composition)];
  if (show) {
    const rows = Array.from({ length: 16 }, () => [0, 0xc1, 0x40, 1, 0, 0]).flat();
    parts.push(
      packet(ms, 0x17, [1, 0, ...word(at.x), ...word(at.y), 0x01, 0x40, 0, 16]),
      packet(ms, 0x14, [0, 0, 0, 16, 128, 128, 0, 1, 235, 128, 128, 255]),
      packet(ms, 0x15, [0, 1, 0, 0xc0, 0, 0, rows.length + 4, 0x01, 0x40, 0, 16, ...rows]),
    );
  }
  parts.push(packet(ms, 0x80, []));
  return Uint8Array.from(parts.flatMap(part => [...part]));
}

export function imageSubtitleFixture() {
  let waiting = true;
  return (request: Request): Response => {
    const url = new URL(request.url);
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    const json = (body: unknown, status = 200) => Response.json(body, { status, headers });
    if (url.searchParams.get('source') !== 'mock-pgs') return new Response(null, { status: 404 });
    const base = `${url.pathname}?source=mock-pgs`;
    const value = url.searchParams.get('window');
    if (value === null) return json({
      format: 'pgs', trackId: TRACK, language: 'en', forced: true, default: true, width: 1920, height: 1080,
      canvasSource: 'subtitle', windowDurationMs: 30_000, durationMs: 120_000, windowCount: 4,
      windowUrlTemplate: `${base}&window={window}`, extension: 'sup', contentType: 'application/octet-stream',
      timestampOffsetMs: -5000,
    } satisfies ImageSubtitleListing);
    if (!/^[0-3]$/.test(value)) return json({ code: 'invalid_subtitle_window' }, 400);
    const window = Number(value);
    if (window === 3) return json({ status: 'error', code: 'subtitle_window_unavailable', window }, 502);
    if (window === 0 && waiting && request.method === 'GET') {
      waiting = false;
      headers.set('Retry-After', '1');
      return json({ status: 'pending', window }, 202);
    }
    if (window > 0) headers.append('Link', `<${base}&window=${window - 1}>; rel=prev`);
    headers.append('Link', `<${base}&window=${window + 1}>; rel=next`);
    if (window === 1) return json({ status: 'empty', window });
    headers.set('Content-Type', 'application/octet-stream');
    return new Response(request.method === 'HEAD' ? null : imageSubtitleWindow(window === 0), { headers });
  };
}
