import { expect, test } from 'bun:test';
import { isOfflinePlayback, offlineCheckpoint, offlinePlaybackSessionId, offlineTrackPlan } from '../src/store/playback/offline';
import type { PlaybackPlan } from '../src/wire';

const plan = {
  titleId: 'film',
  durationSeconds: 300,
  revision: 6,
  audioTracks: [{ id: 'default' }, { id: 'alternate' }],
  subtitleTracks: [{ id: 'english' }],
  selectedAudioTrackId: 'default',
  selectedSubtitleTrackId: 'english',
} as PlaybackPlan;

test('offline track changes keep unavailable choices and accept explicit subtitle Off', () => {
  const request = { kind: 'tracks', idempotencyKey: 'pick', sourceGeneration: 3, seekGeneration: 1 } as const;
  const next = offlineTrackPlan(plan, { ...request, audioTrackId: 'missing', subtitleTrackId: null });
  expect(next).toMatchObject({ revision: 7, selectedAudioTrackId: 'default', selectedSubtitleTrackId: null });
  expect(offlineTrackPlan(next, { ...request, audioTrackId: 'alternate', subtitleTrackId: 'missing' }))
    .toMatchObject({ revision: 8, selectedAudioTrackId: 'alternate', selectedSubtitleTrackId: null });
});

test('only a matching offline session can checkpoint observed title progress', () => {
  const id = offlinePlaybackSessionId('film');
  expect(isOfflinePlayback(id)).toBe(true);
  expect(isOfflinePlayback('remote-local-film')).toBe(false);
  expect(offlineCheckpoint(id, plan, { sessionId: 'local-previous', ended: true })).toBeUndefined();
  expect(offlineCheckpoint('remote', plan, { sessionId: 'remote', ended: true })).toBeUndefined();
  expect(offlineCheckpoint(id, plan, { sessionId: id, ended: true }, '2026-12-04T04:00:00Z'))
    .toEqual({ titleId: 'film', durationSeconds: 300, completed: true, observedAt: '2026-12-04T04:00:00Z' });
});
