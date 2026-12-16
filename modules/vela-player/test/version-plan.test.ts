import { expect, test } from 'bun:test';
import type { PlaybackPath, PlaybackPlan } from '@vela/protocol/types';
import type { Snapshot } from '../web/engine/model';
import lab22 from './fixtures/lab22-adaptive-plan.json';
import { observation, sessionFromPlan } from '../web/engine/protocol';

test('a lab.22 plan maps the top-level master order to the supported renditions and warm selector', () => {
  const plan = lab22.plan as PlaybackPlan;
  const selected = plan.paths.find(path => path.id === plan.selectedPathId);
  expect(selected).not.toHaveProperty('ladder');
  expect(plan.ladder?.map(rung => rung.height)).toEqual([720, 2160, 1080, 480, 360, 240]);
  expect(plan.ladder?.map(rung => rung.speed)).toEqual(lab22.masterSpeeds);

  const source = sessionFromPlan(plan, 'https://ether.test/vela/').sources.find(path => path.id === plan.selectedPathId);
  expect(source?.renditions?.map(rung => [rung.height, rung.adaptiveVariant, rung.encodeSpeed])).toEqual([
    [2160, 1, lab22.masterSpeeds[1]],
    [1080, 2, lab22.masterSpeeds[2]],
    [720, 0, lab22.masterSpeeds[0]],
    [480, 3, lab22.masterSpeeds[3]],
    [360, 4, lab22.masterSpeeds[4]],
    [240, 5, lab22.masterSpeeds[5]],
  ]);
  const target = source?.renditions?.find(rung => rung.adaptiveVariant === lab22.warmRequest.variant);
  expect(target).toMatchObject({ height: 240, bandwidth: 464000, copyRung: false });
  expect(lab22.warmStatus).toBe(202);
  expect(lab22.warmReply).toEqual({ warming: true });
});

test('a version plan carries its selected transport and external subtitle into the web session', () => {
  const plan = {
    sessionId: 's', revision: 2, state: 'ready', positionSeconds: 20, sourceGeneration: 2, seekGeneration: 2,
    selectedVersionId: 'edition-b', selectedPathId: 'primary', selectedSubtitleTrackId: 'sub-b',
    paths: [{ id: 'primary', kind: 'remux', transport: 'hls', url: '/new/index.m3u8',
      mimeType: 'application/vnd.apple.mpegurl', readiness: 'ready', qualities: [], boundaries: [] }],
    audioTracks: [], chapters: [], fallback: { state: 'unsupported' },
    subtitleTracks: [{ id: 'sub-b', kind: 'subtitle', name: 'English', language: 'en', codec: 'webvtt',
      delivery: { kind: 'external', format: 'webvtt', url: '/new/english.vtt' } }],
  } satisfies PlaybackPlan;
  const session = sessionFromPlan(plan, 'https://ether.test/vela/');
  expect(session.selectedVersionId).toBe('edition-b');
  expect(session.sources.find(source => source.id === session.selectedSourceId))
    .toMatchObject({ delivery: 'hls', url: 'https://ether.test/new/index.m3u8' });
  expect(session.subtitleTrackId).toBe('sub-b');
  expect(session.subtitleTracks[0]?.delivery).toEqual({
    kind: 'external', format: 'webvtt', url: 'https://ether.test/new/english.vtt',
  });
});

test('a sidecar opening after a source change does not report subtitles Off', () => {
  const snapshot = {
    sessionId: 's', sourceId: 'primary', sourceGeneration: 2, seekGeneration: 2,
    position: 20, state: 'playing', playable: [], subtitleTrackId: null, pendingSubtitleTrackId: 'sub-b',
  } as unknown as Snapshot;
  expect(observation(snapshot, 2)).not.toHaveProperty('subtitleTrackId');
  expect(observation({ ...snapshot, pendingSubtitleTrackId: null, subtitleTrackId: 'sub-b' }, 3))
    .toHaveProperty('subtitleTrackId', 'sub-b');
  expect(observation({ ...snapshot, pendingSubtitleTrackId: null }, 4)).toHaveProperty('subtitleTrackId', null);
  expect(observation({ ...snapshot, pendingSubtitleTrackId: null, subtitleTrackId: 'sub-b', subtitleError: 'Could not load subtitle' }, 5))
    .not.toHaveProperty('subtitleTrackId');
});

test('startup recovery offers brokered HLS on the same source, timeline and edition', () => {
  const original = { id: 'original', kind: 'direct', transport: 'file', url: '/original.mp4',
    mimeType: 'video/mp4', readiness: 'ready', sourceId: 'item', timelineId: 'timeline', edition: 'cut',
    qualities: [], boundaries: [] } satisfies PlaybackPath;
  const converted = { ...original, id: 'converted', kind: 'transcode', transport: 'hls',
    url: '/converted.m3u8', mimeType: 'application/vnd.apple.mpegurl' } satisfies PlaybackPath;
  const { url: _, ...lazy } = converted;
  const plan = {
    sessionId: 's', revision: 1, state: 'ready', positionSeconds: 15, sourceGeneration: 1, seekGeneration: 1,
    selectedSubtitleTrackId: null, selectedPathId: original.id, paths: [original, converted, { ...converted, id: 'remux', kind: 'remux' }, { ...lazy, id: 'lazy', readiness: 'on-demand' },
      { ...converted, id: 'other-source', sourceId: 'other' }, { ...converted, id: 'other-edition', edition: '' },
      { ...converted, id: 'unknown-timeline', timelineId: undefined }, { ...converted, id: 'unavailable', readiness: 'unavailable' }],
    audioTracks: [], subtitleTracks: [], chapters: [], fallback: { state: 'idle' },
  } satisfies PlaybackPlan;
  const session = sessionFromPlan(plan, 'https://ether.test/vela/');
  expect(session.startupFallbackSources?.map(path => path.id)).toEqual(['remux', 'converted', 'lazy']);
  expect(session.sources.find(source => source.id === 'converted')?.recoveryAllowed).toBe(false);
  expect(session.onDemandSources?.map(path => path.id)).toEqual(['lazy']);
  expect(sessionFromPlan({ ...plan, selectedPathId: converted.id }, 'https://ether.test/').startupFallbackSources).toEqual([]);
});
