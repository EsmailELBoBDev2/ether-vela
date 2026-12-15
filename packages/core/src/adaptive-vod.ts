import { HEADROOM, playerAdapts } from './delivery';
import type { PlaybackPlan } from './wire';

/** Settings for an engine that selects and loads its own adaptive VOD renditions. */
const policy = {
  resumeMs: [1_000, 5_000, 10_000],
  smoothPlaybackMs: 60_000,
  upgradeDownloadMs: 12_000,
  upgradeBufferMs: 15_000,
  holdAfterStallMs: 30_000,
  bandwidthFraction: HEADROOM,
  abandonAfterDurationMultiple: 2,
  coldStartMinMs: 10_000,
  coldStartTargetMultiple: 3,
} as const;

export function adaptiveVodPolicy(plan: PlaybackPlan | null | undefined) {
  if (plan && !plan.live && !plan.channelId && plan.media !== 'audio' && playerAdapts(plan)) return policy;
}
