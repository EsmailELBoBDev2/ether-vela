import type { PlaybackPath, QualityTarget } from '../wire';

const size = (a: QualityTarget, b: QualityTarget) => a.height - b.height || a.bitrate - b.bitrate;

/** Keep the engine's normal order except for known smaller transcodes, closest first. */
export function smallerTranscodes(paths: PlaybackPath[], refusedId: string): string[] {
  const refused = paths.find(path => path.id === refusedId && path.kind === 'transcode')?.quality;
  if (!refused) return [];
  return paths
    .filter(path => path.kind === 'transcode' && path.quality && size(path.quality, refused) < 0)
    .sort((a, b) => size(b.quality!, a.quality!))
    .map(path => path.id);
}
