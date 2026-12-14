import type { PlayerCapabilities } from '@vela/player-api';
import type { PlaybackPlan } from '@vela/protocol/types';

const bitmapFormat = (format: string) => format === 'dvdsub' ? 'vobsub' : format;

/** Older Ether labs use one list for embedded tracks and broker windows. On the original
 * file, the selected stream is still present for a host that only decodes it in the container. */
export function embeddedBitmapSubtitles(plan: PlaybackPlan, caps: PlayerCapabilities | undefined): PlaybackPlan {
  const path = plan.paths.find(path => path.id === plan.selectedPathId);
  if (!caps?.imageSubtitleWindowFormats || path?.kind !== 'direct' || path.transport !== 'file') return plan;
  const windows = caps.imageSubtitleWindowFormats.map(bitmapFormat);
  const embedded = caps.subtitleFormats.map(bitmapFormat);
  let changed = false;
  const subtitleTracks = plan.subtitleTracks.map(track => {
    const delivery = track.delivery;
    if (delivery?.kind !== 'external' || track.streamIndex === undefined) return track;
    const format = bitmapFormat(delivery.format);
    if (!['pgs', 'vobsub'].includes(format) || windows.includes(format) || !embedded.includes(format)) return track;
    changed = true;
    return { ...track, delivery: { kind: 'embedded' as const } };
  });
  return changed ? { ...plan, subtitleTracks } : plan;
}
