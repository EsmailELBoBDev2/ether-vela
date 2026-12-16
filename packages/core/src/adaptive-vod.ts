import { HEADROOM, playerAdapts } from './delivery';
import type { PlaybackPlan } from './wire';

/** Settings for an engine that selects and loads its own adaptive VOD renditions. */
export const adaptiveVod = {
  resumeMs: [1_000, 5_000, 10_000],
  smoothPlaybackMs: 60_000,
  upgradeDownloadMs: 12_000,
  upgradeBufferMs: 15_000,
  holdAfterStallMs: 30_000,
  bandwidthFraction: HEADROOM,
  abandonAfterDurationMultiple: 2,
  coldHeight: 720,
  historyMaxAgeMs: 30 * 60_000,
  fastUpgradeMargin: 1.5,
  fastUpgradeBufferMs: 1_000,
  unopenedUpgradeBufferMs: 3_500,
  probeRealtimeFactor: 1.3,
  probeMarginMs: 1_000,
  probeRetryMs: 2_000,
  probeMaxRetryMs: 16_000,
  probeValidMs: 8_000,
  minTranscodeBufferGrowthMs: 150,
  sameHeightDowngradeMargin: 1.25,
  replaceMinRungs: 2,
  retainBufferMs: 6_000,
  openingAbandonMinMs: 4_000,
  coldStartMinMs: 10_000,
  coldStartTargetMultiple: 3,
} as const;

export function adaptiveVodPolicy(plan: PlaybackPlan | null | undefined) {
  if (plan && !plan.live && !plan.channelId && plan.media !== 'audio' && playerAdapts(plan)) return adaptiveVod;
}

export function openingRendition<T extends { bandwidth: number; height?: number }>(
  ladder: readonly T[], estimate: number | null, unmetered: boolean,
): T | undefined {
  const sorted = [...ladder].sort((a, b) => a.bandwidth - b.bandwidth);
  return sorted.filter(r => estimate !== null
    ? r.bandwidth <= estimate * adaptiveVod.bandwidthFraction
    : unmetered && !!r.height && r.height <= adaptiveVod.coldHeight).at(-1) ?? sorted[0];
}

export function fastUpgradeBudget(previous: number, latest: number): number {
  return Math.min(previous, latest) * adaptiveVod.bandwidthFraction / adaptiveVod.fastUpgradeMargin;
}

export function freshThroughput(rate: number, ageMs: number): number | null {
  return Number.isFinite(rate) && rate > 0 && ageMs >= 0 && ageMs < adaptiveVod.historyMaxAgeMs ? rate : null;
}

export function probeCanSwitch(durationMs: number, elapsedMs: number, bufferMs: number): boolean {
  return elapsedMs > 0 && durationMs >= elapsedMs * adaptiveVod.probeRealtimeFactor &&
    bufferMs >= elapsedMs + adaptiveVod.probeMarginMs;
}
