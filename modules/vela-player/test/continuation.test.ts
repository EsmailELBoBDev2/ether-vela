import { expect, test } from 'bun:test';
import type { Source } from '../web/engine/model';
import { playsOnAfterEnd, resumeVodRung } from '../web/engine/host/continuation';

const base = { ended: true, sameSession: true, serverState: 'playing', sourceGeneration: 2, previousSourceGeneration: 1 };
test('a session moved on to a new source after its media ended plays on (the next part)', () => {
  expect(playsOnAfterEnd(base)).toBe(true);
});
test('an ended title, a paused session, another session or the same source stays as it is', () => {
  expect(playsOnAfterEnd({ ...base, serverState: 'ended' })).toBe(false);
  expect(playsOnAfterEnd({ ...base, serverState: 'paused' })).toBe(false);
  expect(playsOnAfterEnd({ ...base, sameSession: false })).toBe(false);
  expect(playsOnAfterEnd({ ...base, sourceGeneration: 1 })).toBe(false);
  expect(playsOnAfterEnd({ ...base, ended: false })).toBe(false);
});

test('a replacement master retains the Auto rung with fresh IDs and URLs only for the same title', () => {
  const previous = { id: 'before', mediaId: 'film', edition: '', sources: [], audioTracks: [], subtitleTracks: [] };
  const next = { ...previous, id: 'after' };
  const current = { id: 'base', url: '/old', mime: 'video/mp4', height: 2160, bandwidth: 48.2e6 };
  const replacement = { ...current, id: 'uhd', url: '/new' };
  const offer: Source = {
    id: 'path', strategy: 'transcode', delivery: 'hls', mime: 'application/x-mpegURL', url: '/master',
    edition: '', timeline: 'main', adaptive: true, openingBudget: 7.4e6, initialRenditionId: 'base',
    renditions: [{ ...current, url: '/low', height: 720, bandwidth: 7.4e6 }, replacement],
  };
  expect(resumeVodRung(previous, next, current, offer)).toEqual({ ...offer, openingBudget: 48.2e6, initialRenditionId: 'uhd' });
  expect(resumeVodRung(previous, { ...next, mediaId: 'other' }, current, offer)).toBe(offer);
  expect(resumeVodRung(previous, next, { ...current, height: 1080 }, offer)).toBe(offer);
});
