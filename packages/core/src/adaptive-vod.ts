import { HEADROOM, playerAdapts } from './delivery';
import type { AdaptiveRung, PlaybackPlan } from './wire';

/** Settings for an engine that selects and loads its own adaptive VOD renditions. */
export const adaptiveVod = {
  resumeMs: [1_000, 5_000, 10_000],
  smoothPlaybackMs: 60_000,
  upgradeDownloadMs: 12_000,
  upgradeBufferMs: 8_000,
  minRungSpeed: 1.2,
  bodySampleMinBytes: 4_096,
  holdAfterStallMs: 30_000,
  bandwidthFraction: HEADROOM,
  abandonAfterDurationMultiple: 2,
  unopenedUpgradeBufferMs: 3_500,
  probeRealtimeFactor: 1.3,
  probeMarginMs: 1_000,
  warmHintLeadMs: 80,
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

export function probeCanSwitch(durationMs: number, elapsedMs: number, bufferMs: number): boolean {
  return elapsedMs > 0 && durationMs >= elapsedMs * adaptiveVod.probeRealtimeFactor &&
    bufferMs >= elapsedMs + adaptiveVod.probeMarginMs;
}

export type AdaptiveRungFact = AdaptiveRung & { variant: number };

export function adaptiveRungs(value: unknown): AdaptiveRungFact[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((rung, variant) => {
    if (!rung || !Number.isFinite(rung.height) || rung.height <= 0 ||
      !Number.isFinite(rung.bandwidth) || rung.bandwidth <= 0 || typeof rung.copy !== 'boolean') return [];
    const speed = !rung.copy && Number.isFinite(rung.speed) && rung.speed > 0 ? rung.speed : undefined;
    return [{ variant, height: rung.height, bandwidth: rung.bandwidth, copy: rung.copy, ...(speed !== undefined ? { speed } : {}) }];
  });
}

export function rungCanKeepUp(speed: number | undefined, copy?: boolean): boolean {
  return copy === true || speed === undefined || speed >= adaptiveVod.minRungSpeed;
}

export function firstUpgradeBudget(latestBps: number, confirmedBps: number): number {
  return (confirmedBps || latestBps) * adaptiveVod.bandwidthFraction;
}
