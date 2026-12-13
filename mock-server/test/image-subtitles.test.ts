import { expect, test } from 'bun:test';
import { ImageSubtitleFallback, ImageSubtitleSource, PgsSubtitlePlayback, readPgsWindow } from '../../packages/core/src/protocol/image-subtitles';
import type { PlaybackPlan } from '@vela/protocol/types';
import { imageSubtitleFixture, imageSubtitleTrack } from '../image-subtitles';
import { answerTracks } from '../sessions';
import { PGSDecoder } from '../../modules/vela-player/web/engine/universal/subtitles/pgs';

test('a cold seek into the empty window finds the authored cue, then clears at the next cue boundary', async () => {
  const serve = imageSubtitleFixture();
  const reads: (string | null)[] = [];
  const waits: number[] = [];
  const signal = new AbortController().signal;
  const source = new ImageSubtitleSource('http://mock/sessions/media/s/g/subtitles/7.pgs?source=mock-pgs', '7', async url => {
    reads.push(new URL(url).searchParams.get('window'));
    return serve(new Request(url));
  }, async ms => { waits.push(ms); });
  const listing = await source.describe(signal);
  const landing = await readPgsWindow(source, listing, 1, signal);
  expect(reads).toEqual([null, '1', '0', '0']);
  expect(waits).toEqual([1000]);
  expect(landing.displays.map(set => set.titleMs)).toEqual([28_000]);
  const decoder = new PGSDecoder();
  const decode = (segments: string, time: number) => decoder.push(Uint8Array.from(Buffer.from(segments, 'base64')), time);
  const display = decode(landing.displays[0]!.segments, 28);
  expect(display[0]?.bitmaps[0]).toMatchObject({ width: 320, height: 16, x: 800, y: 1000 });
  const next = await readPgsWindow(source, listing, 2, signal, landing);
  expect(next.displays.map(set => set.titleMs)).toEqual([28_000, 64_000]);
  expect(next.displays[1]?.segments).toBe('');

  const refused = await source.window(listing, 3, signal).catch(error => error);
  const fallback = new ImageSubtitleFallback();
  expect(fallback.take('7', true, refused)).toBe(true);
  expect(fallback.take('7', true, refused)).toBe(false);
});

test('the fixture negotiates forced PGS on direct play and switches to a new burn-in source on request', () => {
  const makePlan = () => ({
    selectedPathId: 'direct', paths: [{ id: 'direct' }, { id: 'transcode' }],
    sourceGeneration: 2, seekGeneration: 3, subtitleTracks: [],
  }) as unknown as PlaybackPlan;
  const supported = makePlan();
  imageSubtitleTrack(supported, '/sessions/media/s/g', true);
  expect(supported.selectedPathId).toBe('direct');
  expect(supported.selectedSubtitleTrackId).toBe('7');
  expect(supported.subtitleTracks[0]).toMatchObject({ forced: true, delivery: { format: 'pgs', canBurnIn: true } });
  answerTracks(supported, { subtitleTrackId: '7', burnImageSubtitles: true });
  expect(supported).toMatchObject({ selectedPathId: 'transcode', sourceGeneration: 3, seekGeneration: 4 });
  expect(supported.subtitleTracks[0]?.delivery).toEqual({ kind: 'burn-in', canRenderExternally: true });

  const incapable = makePlan();
  imageSubtitleTrack(incapable, '/sessions/media/s/g', false);
  expect(incapable.selectedPathId).toBe('transcode');
  expect(incapable.subtitleTracks[0]?.delivery).toEqual({ kind: 'burn-in' });
});

test('playback prefetches one window, reuses it at the boundary and defers a 502 until it is needed', async () => {
  const serve = imageSubtitleFixture();
  const reads: (string | null)[] = [];
  const errors: unknown[] = [];
  const source = new ImageSubtitleSource('http://mock/sessions/media/s/g/subtitles/7.pgs?source=mock-pgs', '7', async url => {
    reads.push(new URL(url).searchParams.get('window'));
    return serve(new Request(url));
  }, async () => {});
  const playback = new PgsSubtitlePlayback(source);
  const ends: number[] = [];
  const update = (ms: number, seek: number, settled = true) =>
    playback.update(ms, seek, window => ends.push(window.endMs), error => errors.push(error), settled);
  await update(29_000, 1);
  expect(reads).toEqual([null, '0', '0', '1']);
  expect(ends).toEqual([30_000, 60_000]);
  expect(update(29_500, 1)).toBeUndefined();
  await update(31_000, 1);
  expect(reads).toEqual([null, '0', '0', '1', '2']);
  expect(ends.slice(-2)).toEqual([60_000, 90_000]);
  await update(63_000, 2);
  expect(reads.at(-1)).toBe('3');
  expect(errors).toEqual([]);
  await update(95_000, 3, false);
  expect(errors).toEqual([]);
  await update(95_000, 3);
  expect(reads.filter(index => index === '3')).toHaveLength(1);
  expect(errors).toHaveLength(1);
  await update(95_100, 3);
  expect(errors).toHaveLength(1);
  expect(new ImageSubtitleFallback().take('7', true, errors[0])).toBe(true);
  playback.stop();
});
