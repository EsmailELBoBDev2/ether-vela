import { STREAMING_LIMITS } from './streaming';
import { HEADROOM, playerAdapts } from './delivery';
import type { AdaptiveRung, ClientCapabilities, PlaybackPlan, PlaybackRequest } from './wire';

/** Settings for an engine that selects and loads its own adaptive VOD renditions. */
export const adaptiveVod = {
  resumeMs: [1_000, 5_000, 10_000],
  smoothPlaybackMs: 60_000,
  upgradeDownloadMs: 12_000,
  upgradeBufferMs: 8_000,
  minRungSpeed: 1.2,
  minEncoderPaceSampleMs: 1_000,
  minEncoderWaitSampleMs: 100,
  bodySampleMinBytes: 4_096,
  firstUpgradeMinBodyBytes: 65_536,
  transcodeStartBufferMs: 1_000,
  holdAfterStallMs: 30_000,
  upgradeRetryCooldownMs: 3_000,
  openingRampMs: 24_000,
  defaultSegmentMs: 4_000,
  openingQueueMarginMs: 500,
  legacyUhdBodySamples: 3,
  bandwidthFraction: HEADROOM,
  abandonAfterDurationMultiple: 2,
  unopenedUpgradeBufferMs: 3_500,
  legacyTranscodeBufferMs: 6_000,
  legacyUhdMinHeight: 2_160,
  legacyUhdMinFromHeight: 1_080,
  warmTranscodeStartupMs: 3_000,
  warmWindowMs: 7_000,
  warmInitWaitMs: 300,
  firstCopyRepairBufferMs: 1_000,
  minTranscodeBufferGrowthMs: 150,
  replaceMinRungs: 2,
  retainBufferMs: 6_000,
  openingAbandonMinMs: 4_000,
  coldStartMinMs: 10_000,
  coldStartTargetMultiple: 3,
} as const;

export function adaptiveVodPolicy(plan: PlaybackPlan | null | undefined) {
  if (plan && !plan.live && !plan.channelId && plan.media !== 'audio' && playerAdapts(plan)) return adaptiveVod;
}

/** Ether intersects this hint with verified source peaks, its route estimate and decoder capabilities. */
export function openingHint(
  client: ClientCapabilities, screen: { width: number; height: number } | undefined,
  metered: boolean, previousBps?: number,
): PlaybackRequest['abr'] {
  if (!screen || !(client.hls || client.mse)) return;
  const width = Math.floor(Math.min(screen.width, client.maxWidth ?? Infinity));
  const height = Math.floor(Math.min(screen.height, client.maxHeight ?? Infinity));
  if (![width, height].every(n => Number.isFinite(n) && n >= 2 && n <= 32768)) return;
  const measured = previousBps !== undefined && Number.isFinite(previousBps) && previousBps > 0;
  const seed = STREAMING_LIMITS[metered ? '720p' : '1080p'];
  const rate = Math.min(client.maxBitrate ?? Infinity, measured ? previousBps * adaptiveVod.bandwidthFraction : seed.maxBitrate);
  return { viewport: { width, height }, networkClass: metered ? 'metered' : 'unmetered',
    sustainableBitrateKbps: Math.max(1, Math.min(10_000_000, Math.floor(rate / 1000))),
    estimateSource: measured ? 'history' : 'seed' };
}

/** Validate against the selected master's offers. Never manufacture a URL from a server hint. */
export function openingQuality(plan: PlaybackPlan, hint: PlaybackRequest['abr'], client?: ClientCapabilities) {
  const opening = plan.openingVariant;
  if (!hint || !opening?.id || !adaptiveVodPolicy(plan)) return;
  const path = plan.paths.find(p => p.id === plan.selectedPathId);
  const quality = path?.qualities?.find(q => q.id === opening.id);
  if (!quality || quality.height !== opening.height || quality.width > hint.viewport.width ||
    quality.height > hint.viewport.height || !(quality.bitrate > 0) ||
    Math.ceil(quality.bitrate / 1000) !== opening.bitrateKbps) return;
  const rung = adaptiveRungs(plan.ladder).find(r => r.height === quality.height && r.bandwidth === quality.bitrate);
  if (!rung || !rungCanKeepUp(rung.speed, rung.copy) || opening.mode !== (rung.copy ? 'copy' : 'transcode')) return;
  // Ether decides local vs remote. Only an explicitly selected copy may bypass the
  // network estimate. A sibling Original or a localized decision reason is no signal.
  if (rung.copy && client) {
    const family = (codec: string) => codec.toLowerCase().split('.')[0]!
      .replace(/^(avc1|avc3)$/, 'h264').replace(/^(hev1|hvc1|h265)$/, 'hevc')
      .replace(/^av01$/, 'av1').replace(/^vp09$/, 'vp9').replace(/^mp4a$/, 'aac');
    const supports = (codec: string, declared: string[]) => declared.some(c => family(c) === family(codec));
    if (quality.bitrate > (client.maxBitrate ?? Infinity) || quality.width > (client.maxWidth ?? Infinity) ||
      quality.height > (client.maxHeight ?? Infinity) ||
      !supports(quality.codec || quality.videoCodec, client.videoCodecs) ||
      (quality.audioCodec && !supports(quality.audioCodec, client.audioCodecs))) return;
  } else if (opening.bitrateKbps > hint.sustainableBitrateKbps || (rung.copy && hint.estimateSource !== 'history')) return;
  return quality;
}

/** Pick once, before either engine opens media. The engine intersects the result with its playable tracks. */
export function transcodeOpeningBudget(
  plan: PlaybackPlan, metered: boolean, previousBps?: number, maxHeight = Infinity, maxBitrate = Infinity,
): number {
  const path = plan.paths.find(p => p.id === plan.selectedPathId);
  if (!adaptiveVodPolicy(plan) || path?.kind !== 'transcode') return 0;
  const initial = metered ? STREAMING_LIMITS['720p'] : STREAMING_LIMITS['1080p'];
  const measured = previousBps !== undefined && Number.isFinite(previousBps) && previousBps > 0;
  const budget = Math.min(maxBitrate, measured ? previousBps * adaptiveVod.bandwidthFraction : initial.maxBitrate);
  const height = Math.min(maxHeight, measured ? Infinity : initial.maxHeight);
  const facts = adaptiveRungs(plan.ladder);
  const offers = facts.length ? facts : (path.qualities ?? []).map(q => ({
    height: q.height, bandwidth: q.bitrate, speed: undefined, copy: false,
  }));
  if (!offers.length) return Math.max(1, Math.floor(budget));
  // Unknown UHD encoder capacity is not established by a fast network alone.
  return Math.max(1, ...offers.filter(r => r.height <= height && r.bandwidth <= budget &&
    rungCanKeepUp(r.speed, r.copy) && (r.copy || r.height < adaptiveVod.legacyUhdMinHeight || r.speed !== undefined))
    .map(r => r.bandwidth));
}

export function mayAbandonOpeningLoad(played: boolean, completed: boolean, encoder: boolean): boolean {
  return !completed && (!played || !encoder);
}

export function rungSwitchBufferMs(transcode: boolean, speed: number | undefined, segmentMs: number, height = 0): number {
  if (!transcode) return 0;
  if (speed === undefined) {
    // Cover one more fragment when an unmeasured UHD encoder starts cold.
    const extra = height >= adaptiveVod.legacyUhdMinHeight ? (segmentMs > 0 ? segmentMs : adaptiveVod.defaultSegmentMs) : 0;
    return adaptiveVod.legacyTranscodeBufferMs + extra;
  }
  return speed < adaptiveVod.minRungSpeed ? Infinity : adaptiveVod.warmTranscodeStartupMs + Math.max(0, segmentMs);
}

export function openingTranscodeBufferMs(segmentMs: number): number {
  const segment = segmentMs > 0 ? segmentMs : adaptiveVod.defaultSegmentMs;
  return adaptiveVod.legacyTranscodeBufferMs + segment;
}

export function openingTranscodeQueueFull(bufferMs: number, segmentMs: number, speed: number): boolean {
  const segment = segmentMs > 0 ? segmentMs : adaptiveVod.defaultSegmentMs;
  return (bufferMs + segment) / speed > openingTranscodeBufferMs(segment) + adaptiveVod.openingQueueMarginMs;
}

export function encoderPacedResponse(paced: string | null, ranges: string | null, contentLength: string | null): boolean {
  // Legacy Ether starts with a keepalive free box before the media fragment exists.
  return paced !== null ? paced.trim() === '1' : ranges?.trim().toLowerCase() === 'none' && contentLength === null;
}

export function canChangeRungHeight(encoder: boolean, from: number | undefined, to: number | undefined): boolean {
  return !encoder || !from || !to || from !== to;
}

export function canCommitFirstTarget(encoder: boolean, height: number, highestEligibleHeight: number, usefulBodies: number): boolean {
  return !encoder || height >= highestEligibleHeight || usefulBodies >= 2;
}

export function transcodeCanGrow(growthMs: number, capped: boolean, mediaMs: number, loadMs: number): boolean {
  return growthMs >= adaptiveVod.minTranscodeBufferGrowthMs ||
    (capped && loadMs > 0 && mediaMs - loadMs >= adaptiveVod.minTranscodeBufferGrowthMs);
}

export function queuedRepairRetainMs(encoder: boolean, firstUpgrade: boolean): number | undefined {
  if (encoder) return undefined;
  return firstUpgrade ? adaptiveVod.firstCopyRepairBufferMs : adaptiveVod.retainBufferMs;
}

export function shouldRetreatFromEncoderUpgrade(
  segmentsLoaded: number, durationMs: number, elapsedMs: number, bufferMs: number, previousSlow: boolean,
): boolean {
  return bufferMs < adaptiveVod.unopenedUpgradeBufferMs ||
    (segmentsLoaded >= 2 && previousSlow && durationMs > 0 && elapsedMs > durationMs);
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

export function encoderPace(mediaMs: number, headersMs: number | undefined): number | undefined {
  if (mediaMs < adaptiveVod.minEncoderPaceSampleMs || headersMs === undefined ||
    headersMs < adaptiveVod.minEncoderWaitSampleMs) return;
  return mediaMs / headersMs;
}

export function encoderCanUpgrade(
  advertisedSpeed: number | undefined, observedSpeed: number | undefined,
  currentHeight: number | undefined, targetHeight: number | undefined,
): boolean {
  if (advertisedSpeed !== undefined) return rungCanKeepUp(advertisedSpeed);
  // On a legacy transcode, a fast SD encoder tells us little about UHD output.
  // Require measured pace at HD or above before the sustained upgrade to UHD.
  if (targetHeight !== undefined && targetHeight >= adaptiveVod.legacyUhdMinHeight) {
    return observedSpeed !== undefined && currentHeight !== undefined &&
      currentHeight >= adaptiveVod.legacyUhdMinFromHeight &&
      observedSpeed >= adaptiveVod.minRungSpeed * Math.max(1, targetHeight / currentHeight);
  }
  if (observedSpeed === undefined || !currentHeight || !targetHeight) return true;
  // Without server facts, reserve extra encode time as output resolution grows.
  // Decode and tone mapping can share a fixed cost, so this is a margin, not a speed prediction.
  const required = adaptiveVod.minRungSpeed * Math.sqrt(Math.max(1, targetHeight / currentHeight));
  return observedSpeed >= required;
}

export function firstUpgradeBudget(peakBodyBps: number): number {
  // An encoder-paced response can understate available network capacity.
  // Preserve the fastest body in the short observation window until the first jump.
  return peakBodyBps * adaptiveVod.bandwidthFraction;
}

let nextWarmAttempt = 0;

/** Admission is scoped to one variant and one bounded server warm window. */
export class AdaptiveWarmGate {
  private requests = new Map<number, { attempt: number; at: number; admitted?: boolean }>();

  hint(variant: number, speed: number | undefined, now: number) {
    if (speed === undefined || speed < adaptiveVod.minRungSpeed) return;
    if (this.requests.has(variant)) return;
    const attempt = ++nextWarmAttempt;
    this.requests.set(variant, { attempt, at: now });
    return { variant, attempt };
  }

  resolve(variant: number, attempt: number, admitted: boolean) {
    const request = this.requests.get(variant);
    if (request?.attempt === attempt && request.admitted === undefined) {
      request.admitted = admitted;
    }
  }

  waitForInitMs(variant: number | undefined, now: number, bufferMs: number, reserveMs: number): number {
    const request = variant === undefined ? undefined : this.requests.get(variant);
    return request && request.admitted === undefined
      ? Math.max(0, Math.min(adaptiveVod.warmInitWaitMs - (now - request.at), bufferMs - reserveMs)) : 0;
  }

  hintAgeMs(variant: number | undefined, now: number): number | undefined {
    const request = variant === undefined ? undefined : this.requests.get(variant);
    return request ? now - request.at : undefined;
  }

  switchBufferMs(variant: number | undefined, speed: number | undefined, segmentMs: number, height: number, now: number): number {
    const legacy = rungSwitchBufferMs(true, undefined, segmentMs, height);
    const request = variant === undefined ? undefined : this.requests.get(variant);
    // A warm hint can shorten the reserve. Pending, refused and expired hints leave the legacy switch available.
    return request?.admitted === true && now - request.at < adaptiveVod.warmWindowMs
      ? Math.min(legacy, rungSwitchBufferMs(true, speed, segmentMs, height)) : legacy;
  }
}
