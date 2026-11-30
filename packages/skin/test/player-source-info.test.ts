import { expect, test } from 'bun:test';
import type { PlaybackPlan } from '@vela/player-api';
import { jellyfinVersion } from '../../core/src/adapter/jellyfin/media';
import { plexVersion } from '../../core/src/adapter/plex/media';
import { playbackSourceInfo } from '../src/widgets/player/present';

const original: PlaybackPlan['paths'][number] = {
  id: 'direct', kind: 'direct', original: true, transport: 'file', readiness: 'ready',
  mimeType: 'video/x-matroska', url: '', qualities: [], boundaries: [],
};

function plan(overrides: Partial<PlaybackPlan> = {}): PlaybackPlan {
  return {
    sessionId: 'session', revision: 1, sourceGeneration: 0, seekGeneration: 0,
    paths: [original], selectedPathId: original.id, state: 'ready', positionSeconds: 0,
    audioTracks: [], subtitleTracks: [], selectedSubtitleTrackId: null, chapters: [],
    fallback: { state: 'unsupported' }, ...overrides,
  };
}

test('Ether reports the playing release instead of the Auto selection and prefers the active path name', () => {
  const p = plan({
    selectedVersionId: 'auto', playingVersionId: 'release', playingLabel: '4K HDR10+ theatrical',
    versions: [
      { id: 'auto', label: 'Auto', availability: 'instant', recommended: true },
      { id: 'release', label: 'Index row', availability: 'instant', recommended: false,
        releaseName: 'Version release', source: 'WEB-DL', edition: 'Theatrical', resolution: '4K',
        dynamicRange: 'hdr10+', videoCodec: 'hevc', sizeBytes: 8 * 1024 ** 3 },
    ],
    paths: [{ ...original, releaseName: 'Resolved release' }],
  });

  expect(playbackSourceInfo(p)).toEqual({
    label: '4K HDR10+ theatrical', releaseName: 'Resolved release',
    details: 'HEVC · WEB-DL · 8.0 GB', delivery: 'Original file',
  });
  expect(playbackSourceInfo(p, original)?.releaseName).toBe('Version release');
  expect(playbackSourceInfo({ ...p, playingVersionId: null }, original)).toMatchObject({
    label: '4K HDR10+ theatrical', releaseName: '', details: '',
  });
  expect(playbackSourceInfo(plan())).toBeUndefined();
});

test('Plex keeps server directories private and names a remux independently of its source edition', () => {
  const version = plexVersion({
    id: 42, videoResolution: '1080', videoCodec: 'hevc',
    Part: [{ file: 'D:\\Private\\Movies\\Feature.mkv', size: 2 * 1024 ** 3 }],
  }, 0, 'Extended');
  const path = {
    ...original, kind: 'remux' as const, original: false, transport: 'hls' as const,
    quality: { width: 1920, height: 1080, bitrate: 4_000_000, codec: 'hevc' as const },
  };
  const p = plan({ selectedVersionId: version.id, versions: [version], paths: [path] });

  expect(playbackSourceInfo(p)).toEqual({
    label: '1080p HEVC', releaseName: 'Feature.mkv', details: 'Extended · 2.0 GB',
    delivery: 'Remux · 1080p · HEVC · 4 Mbps',
  });
  expect(plexVersion({ Part: [{ file: '/media/Part1.mkv' }, { file: '/media/Part2.mkv' }] }, 0).releaseName)
    .toBeUndefined();
});

test('Jellyfin and Emby keep source HDR distinct from decoded conversion quality', () => {
  const version = jellyfinVersion({
    Id: 'file', Name: 'Cinema', Path: '/library/films/Feature.mkv', Size: 16 * 1024 ** 3,
    MediaStreams: [{ Type: 'Video', Index: 0, Codec: 'hevc', Width: 3840, Height: 1600, ColorTransfer: 'smpte2084' }],
  });
  const path = { ...original, kind: 'transcode' as const, original: false, transport: 'hls' as const };
  const p = plan({ selectedVersionId: 'file', versions: [version!], paths: [path] });

  expect(playbackSourceInfo(p, path, { resolution: '720p', video: 'H.264 · SDR' })).toEqual({
    label: 'Cinema', releaseName: 'Feature.mkv', details: '4K · HEVC · HDR10 · 16.0 GB',
    delivery: 'Transcode · 720p · H.264 · SDR',
  });
  expect(jellyfinVersion({ Id: 'bare' })).toBeUndefined();
  expect(jellyfinVersion({ Id: 'remote', Name: 'Cinema', Path: 'https://example.invalid/file?token=private' })?.releaseName)
    .toBeUndefined();
});
