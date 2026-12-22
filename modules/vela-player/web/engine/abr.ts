import { adaptiveVod, canChangeRungHeight, canCommitFirstTarget, encoderCanUpgrade, encoderPace, firstUpgradeBudget, rungCanKeepUp, transcodeCanGrow } from '@vela/core';
import { DecoderPressure } from './decoder-pressure';
import type { Rendition } from './model';

export class SegmentBodyTransfer {
  private firstMs = 0;
  private lastMs = 0;
  bytes = 0;

  read(count: number, atMs: number) {
    if (count <= 0) return;
    if (this.bytes === 0) this.firstMs = atMs;
    this.lastMs = atMs;
    this.bytes += count;
  }

  get durationMs() {
    return this.lastMs - this.firstMs;
  }
}
export class BandwidthEstimator {
  private fast = 0;
  private slow = 0;
  private samples: number[] = [];
  private media: { rate: number; at: number; bytes: number; rendition?: string }[] = [];
  private observingSince = 0;
  private pacedAt?: number;

  clearMedia() {
    this.media = [];
    this.pacedAt = undefined;
  }

  vod(now: number, rendition?: string): {
    latest: number; first: number; sustained: number; downgrade: number; usefulBodies: number; legacyUhdBudget: number; paced?: boolean;
  } {
    const paced = this.pacedAt !== undefined && now - this.pacedAt <= adaptiveVod.upgradeDownloadMs;
    const latest = this.media.at(-1);
    if (!latest || now - latest.at > adaptiveVod.upgradeDownloadMs) {
      return { paced, latest: 0, first: 0, sustained: 0, downgrade: 0, usefulBodies: 0, legacyUhdBudget: 0 };
    }
    const recent = this.media.filter(sample => now - sample.at <= adaptiveVod.upgradeDownloadMs);
    const useful = recent.filter(sample => sample.bytes >= adaptiveVod.firstUpgradeMinBodyBytes);
    const sameRung = useful.filter(sample => rendition !== undefined && sample.rendition === rendition);
    const previous = useful.at(-2)?.rate ?? 0;
    return {
      paced, latest: latest.rate,
      first: firstUpgradeBudget(Math.max(0, ...useful.map(sample => sample.rate))),
      usefulBodies: useful.length,
      legacyUhdBudget: sameRung.length >= adaptiveVod.legacyUhdBodySamples
        ? firstUpgradeBudget(Math.min(...sameRung.map(sample => sample.rate))) : 0,
      downgrade: previous ? Math.max(previous, useful.at(-1)!.rate) * adaptiveVod.bandwidthFraction : 0,
      sustained: recent.length >= 2 && now - this.observingSince >= adaptiveVod.upgradeDownloadMs
        ? Math.min(...recent.map(sample => sample.rate)) * adaptiveVod.bandwidthFraction : 0,
    };
  }
  get adaptiveBody() {
    const body = this.media.at(-1);
    return body && body.bytes >= adaptiveVod.firstUpgradeMinBodyBytes ? { bytes: body.bytes, bps: body.rate } : undefined;
  }
  get history() {
    return [...this.samples];
  }
  get bps(): number | null {
    return this.fast ? Math.min(this.fast, this.slow) : null;
  }
  latestTransfer?: { bytes: number; bps: number; at: number };
  sample(bytes: number, elapsedMs: number, cached: boolean) {
    if (cached || bytes < 16384 || elapsedMs < 50) return;
    this.record(bytes, elapsedMs, elapsedMs);
    const bps = (bytes * 8000) / elapsedMs;
    this.latestTransfer = { bytes, bps, at: Date.now() };
  }

  sampleSegment(
    body: SegmentBodyTransfer, elapsedMs: number, cached: boolean, now = performance.now(),
    evidence?: { rendition?: string; paced: boolean },
  ) {
    // A single read supplies no body interval. Bound timing precision for short bursts.
    if (!cached && evidence?.paced) {
      this.pacedAt = now;
      return;
    }
    if (cached || body.bytes < adaptiveVod.bodySampleMinBytes || body.durationMs <= 0) return;
    const transferMs = Math.max(body.durationMs, 1);
    // Keep the smoothing time scale independent of how quickly the body arrived.
    this.record(body.bytes, transferMs, elapsedMs);
    const previous = this.media.at(-1);
    if (!previous || now - previous.at > adaptiveVod.upgradeDownloadMs) {
      this.clearMedia();
      this.observingSince = now;
    }
    while (this.media.length && now - this.media[0].at > adaptiveVod.upgradeDownloadMs) this.media.shift();
    this.media.push({ rate: body.bytes * 8000 / transferMs, at: now, bytes: body.bytes, rendition: evidence?.rendition });
  }

  private record(bytes: number, transferMs: number, observationMs: number) {
    const rate = (bytes * 8000) / transferMs,
      seconds = observationMs / 1000;
    const blend = (old: number, halfLife: number) =>
      old ? old + (rate - old) * (1 - 2 ** (-seconds / halfLife)) : rate;
    this.fast = blend(this.fast, 3);
    this.slow = blend(this.slow, 10);
    this.samples.push(this.bps!);
    if (this.samples.length > 30) this.samples.shift();
  }
}
export class AdaptiveBitrate {
  readonly decoder = new DecoderPressure();
  private upSince = 0;
  manual: string | null = null;
  expensive = false;
  private downSince = 0;
  private holdUntil = 0;
  private readonly retryAfter = new Map<string, number>();
  private retreatFrom?: string;
  private readonly loadedRenditions = new Set<string>();

  private openingBandwidth?: number;
  private steppedUp = false;
  get firstUpgradePending() { return !this.steppedUp; }
  private bufferObservation?: { id: string; seconds: number; growing: boolean };
  private encoderObservation?: { id: string; pace: number };

  loadedVod(rendition: Rendition, buffer: number, mediaMs = 0, headersMs?: number, capped = false, loadMs = 0) {
    this.loadedRenditions.add(rendition.id);
    this.openingBandwidth ??= rendition.bandwidth;
    if (rendition.bandwidth > this.openingBandwidth) this.steppedUp = true;
    const previous = this.bufferObservation;
    if (previous?.id !== rendition.id) this.encoderObservation = undefined;
    else if (this.usesEncoder(rendition)) {
      const pace = encoderPace(mediaMs, headersMs);
      if (pace !== undefined) this.encoderObservation = { id: rendition.id, pace };
    }
    this.bufferObservation = {
      id: rendition.id,
      seconds: buffer,
      growing: previous?.id === rendition.id && transcodeCanGrow((buffer - previous.seconds) * 1000, capped, mediaMs, loadMs),
    };
  }

  usesEncoder(rendition: Rendition) {
    return rendition.copyRung === undefined ? this.expensive : !rendition.copyRung;
  }

  needsStartup(rendition: Rendition) {
    return this.usesEncoder(rendition) && !this.loadedRenditions.has(rendition.id);
  }

  retreatFromSlowUpgrade(rendition: Rendition) {
    this.retreatFrom = rendition.id;
  }

  available(id: string, now: number) {
    return now >= (this.retryAfter.get(id) ?? 0);
  }

  holdAfterStall(now: number, failed?: Rendition) {
    if (failed) this.retryAfter.set(failed.id, now + adaptiveVod.holdAfterStallMs);
    this.holdUntil = now + adaptiveVod.defaultSegmentMs;
    this.bufferObservation = undefined;
    this.encoderObservation = undefined;
  }

  openVod(ladder: Rendition[], budget = 0, preferred?: string) {
    const sorted = [...ladder].sort((a, b) => a.bandwidth - b.bandwidth);
    // The opening budget may be a seed. Only an actual climb ends the first jump.
    this.steppedUp = false;
    return sorted.find(r => r.id === this.manual) ??
      sorted.find(r => r.id === preferred && r.bandwidth === budget && rungCanKeepUp(r.encodeSpeed, r.copyRung)) ??
      sorted.filter(r => r.bandwidth <= budget && rungCanKeepUp(r.encodeSpeed, r.copyRung)).at(-1) ?? sorted[0];
  }

  chooseVod(
    ladder: Rendition[], current: Rendition, buffer: number, estimate: ReturnType<BandwidthEstimator['vod']>,
    now: number, opening = false,
  ): Rendition {
    const sorted = [...ladder].sort((a, b) => a.bandwidth - b.bandwidth);
    const manual = sorted.find(r => r.id === this.manual);
    if (manual) return manual;
    const available = sorted.filter(r => this.available(r.id, now));
    if (this.retreatFrom === current.id) {
      this.retreatFrom = undefined;
      this.holdAfterStall(now, current);
      return available.filter(r => r.bandwidth < current.bandwidth && rungCanKeepUp(r.encodeSpeed, r.copyRung) &&
        canChangeRungHeight(this.usesEncoder(r), current.height, r.height)).at(-1) ?? current;
    }
    const blocked = this.decoder.blockedHeight(now);
    const bufferMs = buffer * 1000;
    const growing = !this.usesEncoder(current) ||
      (this.bufferObservation?.id === current.id && this.bufferObservation.growing);
    const minimumMs = opening ? Math.min(adaptiveVod.upgradeBufferMs, adaptiveVod.legacyTranscodeBufferMs) : adaptiveVod.upgradeBufferMs;
    if ((!this.steppedUp || (growing && bufferMs >= minimumMs)) &&
      now >= this.holdUntil) {
      const budget = this.steppedUp ? estimate.sustained : estimate.first;
      const observedPace = this.encoderObservation?.id === current.id ? this.encoderObservation.pace : undefined;
      const eligible = available.filter(r => r.bandwidth > current.bandwidth && (r.height ?? 0) < blocked &&
        canChangeRungHeight(this.usesEncoder(r), current.height, r.height) &&
        (!this.usesEncoder(r) || encoderCanUpgrade(r.encodeSpeed, observedPace, current.height, r.height)));
      // If Ether cannot serve a completed range, trial just the next encoder
      // under the normal switch reserve and two-segment retreat guard.
      if (estimate.paced && !estimate.latest && bufferMs >= adaptiveVod.upgradeBufferMs &&
        this.usesEncoder(current) && eligible[0] && this.usesEncoder(eligible[0]) &&
        (eligible[0].height ?? 0) < adaptiveVod.legacyUhdMinHeight) return eligible[0];
      const target = eligible.filter(r => r.bandwidth <= budget && (!this.usesEncoder(r) || r.encodeSpeed !== undefined ||
        (r.height ?? 0) < adaptiveVod.legacyUhdMinHeight || r.bandwidth <= estimate.legacyUhdBudget)).at(-1);
      if (target && (this.steppedUp || canCommitFirstTarget(
        this.usesEncoder(target), target.height ?? 0, Math.max(0, ...eligible.map(r => r.height ?? 0)), estimate.usefulBodies,
      ))) return target;
    }
    const downBudget = bufferMs < adaptiveVod.unopenedUpgradeBufferMs && !this.usesEncoder(current)
      ? estimate.latest * adaptiveVod.bandwidthFraction : estimate.downgrade;
    if (downBudget > 0 && current.bandwidth > downBudget) {
      const lower = available.filter(r => r.bandwidth < current.bandwidth && r.bandwidth <= downBudget &&
        rungCanKeepUp(r.encodeSpeed, r.copyRung) &&
        (!this.needsStartup(r) || bufferMs < adaptiveVod.unopenedUpgradeBufferMs) &&
        canChangeRungHeight(this.usesEncoder(r), current.height, r.height)).at(-1);
      if (lower) {
        this.holdAfterStall(now, current);
        return lower;
      }
    }
    if (current.height && current.height >= blocked) {
      // A decoder cap can start the next smaller encoder. Never cascade down
      // through already loaded rungs or start a network stall hold for this.
      return sorted.filter(r => r.height && r.height < blocked && rungCanKeepUp(r.encodeSpeed, r.copyRung))
        .sort((a, b) => a.height! - b.height!).at(-1) ?? current;
    }
    return current;
  }

  choose(
    ladder: Rendition[],
    current: Rendition | undefined,
    buffer: number,
    throughput: number | null,
    dropRatio: number,
    now: number,
  ): Rendition {
    const sorted = [...ladder].sort((a, b) => a.bandwidth - b.bandwidth);
    if (!sorted.length) throw new Error('No playable renditions');
    const manual = sorted.find((r) => r.id === this.manual);
    if (manual) return manual;
    const budget = (throughput ?? sorted[0].bandwidth) * (buffer < 4 ? 0.55 : buffer < 12 ? 0.7 : 0.85);
    let next = sorted.filter((r) => r.bandwidth <= budget).at(-1) ?? sorted[0];
    if (buffer < 2) next = sorted[0];
    if (dropRatio > 0.05 && current)
      next = sorted.filter((r) => r.bandwidth < current.bandwidth).at(-1) ?? sorted[0];
    if (this.expensive && current && next.bandwidth < current.bandwidth) {
      if (buffer >= 8) {
        this.downSince = 0;
        return current;
      }
      if (!this.downSince) this.downSince = now;
      if (now - this.downSince < 5000) return current;
      this.downSince = 0;
    } else this.downSince = 0;
    if (current && next.bandwidth > current.bandwidth) {
      if (dropRatio > 0.01) {
        this.upSince = 0;
        return current;
      }
      if (!this.upSince) this.upSince = now;
      // Keep throughput stability across browser-managed fetch pauses, but never up-switch on a low buffer.
      if (buffer < (this.expensive ? 24 : 12) || now - this.upSince < (this.expensive ? 30000 : 12000))
        return current;
      this.upSince = 0;
      return sorted.find((r) => r.bandwidth > current.bandwidth) ?? current;
    }
    this.upSince = 0;
    return next;
  }
  /** A lower segment must beat both the stalled request and buffer exhaustion. */
  abandon(
    current: Rendition,
    lower: Rendition,
    duration: number,
    received: number,
    elapsed: number,
    buffer: number,
  ) {
    if (elapsed < 1000 || lower.bandwidth >= current.bandwidth || buffer > 8 || received <= 0) return false;
    const rate = (received * 8) / (elapsed / 1000);
    const remaining = Math.max(0, current.bandwidth * duration - received * 8) / rate;
    const replacement = (lower.bandwidth * duration) / rate + 0.25;
    return remaining > buffer && replacement < remaining && replacement < Math.max(buffer, 1);
  }
}
