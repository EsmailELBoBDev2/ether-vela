import { expect, test } from 'bun:test';
import type { PlaybackPlan } from '@vela/protocol/types';
import { browserSubtitleFormats } from '../web/capabilities';
import { embeddedBitmapSubtitles } from '../src/windows/embedded-subtitles';
import { mpvCapabilities } from '../src/windows/mpv-format';

test('the browser can draw both bitmap windows over HLS independently of original-file demux', () => {
  const payload = { schemaVersion: 1, embeddedSubtitleFormats: ['pgs'] } as const;
  const caps = { ...payload, embeddedSubtitleFormats: [...payload.embeddedSubtitleFormats] };
  expect(browserSubtitleFormats(caps, true, false)).toEqual({
    subtitleFormats: ['webvtt', 'ether-vtt-window', 'pgs', 'vobsub'],
    imageSubtitleWindowFormats: ['pgs', 'vobsub'],
  });
  expect(browserSubtitleFormats(caps, false, false)).toEqual({
    subtitleFormats: ['webvtt', 'ether-vtt-window', 'pgs', 'vobsub'],
    imageSubtitleWindowFormats: ['pgs', 'vobsub'],
  });
  expect(browserSubtitleFormats(null, false, true)).toEqual({
    subtitleFormats: ['webvtt'], imageSubtitleWindowFormats: [],
  });
});

test('mpv selects the embedded stream when an older Ether lab offers that stream as a bitmap window', () => {
  const track = { id: '7', kind: 'subtitle', name: 'Signs', codec: 'pgs', language: 'eng', streamIndex: 7,
    delivery: { kind: 'external', format: 'pgs', url: '/sessions/media/s/g/subtitles/7.pgs' } } as const;
  const path = { id: 'p', kind: 'direct', transport: 'file', readiness: 'ready', qualities: [],
    url: '/sessions/media/s/g/file' } as const;
  const plan = {
    sessionId: 's', revision: 1, sourceGeneration: 1, seekGeneration: 1, state: 'ready', positionSeconds: 0,
    selectedPathId: 'p', paths: [{ ...path, mimeType: 'video/x-matroska', qualities: [], boundaries: [] }], selectedSubtitleTrackId: track.id,
    subtitleTracks: [track], audioTracks: [], chapters: [], fallback: { state: 'idle' },
  } satisfies PlaybackPlan;
  const mpv = mpvCapabilities({ hdrDisplay: false, passthrough: [] });
  expect(embeddedBitmapSubtitles(plan, mpv).subtitleTracks[0]).toMatchObject({
    id: '7', streamIndex: 7, delivery: { kind: 'embedded' },
  });
  expect(embeddedBitmapSubtitles(plan, { ...mpv, imageSubtitleWindowFormats: ['pgs'] })).toBe(plan);
  const hls = { ...plan, paths: [{ ...plan.paths[0]!, kind: 'remux', transport: 'hls', mimeType: 'application/vnd.apple.mpegurl' }] } satisfies PlaybackPlan;
  expect(embeddedBitmapSubtitles(hls, mpv)).toBe(hls);
});
