import { adaptiveVod, fastUpgradeBudget, freshThroughput, openingRendition } from '@vela/core';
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
  private media: { rate: number; at: number }[] = [];
  private observingSince = 0;

  clearMedia() {
    this.media = [];
  }

  vod(now: number) {
    const latest = this.media.at(-1);
    if (!latest || now - latest.at > adaptiveVod.upgradeDownloadMs) {
      return { confirmed: 0, fast: 0, sustained: 0, downgrade: 0 };
    }
    const recent = this.media.filter(sample => now - sample.at <= adaptiveVod.upgradeDownloadMs);
    const previous = recent.at(-2)?.rate ?? 0;
    return {
      confirmed: Math.min(previous, latest.rate),
      downgrade: previous ? Math.max(previous, latest.rate) * adaptiveVod.bandwidthFraction : 0,
      fast: fastUpgradeBudget(previous, latest.rate),
      sustained: recent.length >= 2 && now - this.observingSince >= adaptiveVod.upgradeDownloadMs
        ? Math.min(...recent.map(sample => sample.rate)) * adaptiveVod.bandwidthFraction : 0,
    };
  }
  get history() {
    return [...this.samples];
  }
  get bps(): number | null {
    return this.fast ? Math.min(this.fast, this.slow) : null;
  }
  sample(bytes: number, elapsedMs: number, cached: boolean) {
    if (cached || bytes < 16384 || elapsedMs < 50) return;
    this.record(bytes, elapsedMs, elapsedMs);
  }

  sampleSegment(body: SegmentBodyTransfer, elapsedMs: number, cached: boolean, now = performance.now()) {
    // Match Android: exclude single reads and small or sub-millisecond transfers.
    if (cached || body.bytes < 16384 || body.durationMs < 1) return;
    // Keep the smoothing time scale independent of how quickly the body arrived.
    this.record(body.bytes, body.durationMs, elapsedMs);
    const previous = this.media.at(-1);
    if (!previous || now - previous.at > adaptiveVod.upgradeDownloadMs) {
      this.clearMedia();
      this.observingSince = now;
    }
    while (this.media.length && now - this.media[0].at > adaptiveVod.upgradeDownloadMs) this.media.shift();
    this.media.push({ rate: body.bytes * 8000 / body.durationMs, at: now });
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
export function vodConnection() {
  // Some browsers expose only effectiveType, which describes speed, even on Wi-Fi.
  const info = (navigator as Navigator & { connection?: { type?: string; saveData?: boolean; effectiveType?: string } }).connection;
  const type = info?.type;
  const unmetered = !info?.saveData && (type === 'wifi' || type === 'ethernet');
  const transport = type === 'wifi' || type === 'ethernet' || type === 'cellular'
    ? type : `unknown-${info?.effectiveType ?? 'transport'}`;
  return { type: transport, unmetered };
}

export class VodThroughputHistory {
  private readonly connection = vodConnection();
  private readonly origin: string;
  constructor(url: string) {
    this.origin = new URL(url, document.baseURI).origin;
  }
  get unmetered() { return this.connection.unmetered; }
  private get key() {
    return this.connection.type === vodConnection().type
      ? `vela:adaptive-vod:${this.origin}|${this.connection.type}` : null;
  }
  read(): number | null {
    try {
      const key = this.key;
      if (!key) return null;
      const value = JSON.parse(localStorage.getItem(key) ?? 'null');
      return value && freshThroughput(value.rate, Date.now() - value.at);
    } catch { return null; }
  }
  record(rate: number) {
    try {
      const key = this.key;
      if (key) localStorage.setItem(key, JSON.stringify({ rate, at: Date.now() }));
    } catch { /* Persistent storage may be disabled. */ }
  }
  invalidate() {
    try {
      const key = this.key;
      if (key) localStorage.removeItem(key);
    } catch { /* Persistent storage may be disabled. */ }
  }
}

export class AdaptiveBitrate {
  private upSince = 0;
  manual: string | null = null;
  expensive = false;
  private downSince = 0;
  private holdUntil = 0;
  private readonly loadedRenditions = new Set<string>();

  private bufferObservation?: { id: string; seconds: number; growing: boolean };

  loadedVod(rendition: Rendition, buffer: number) {
    this.loadedRenditions.add(rendition.id);
    const previous = this.bufferObservation;
    this.bufferObservation = {
      id: rendition.id,
      seconds: buffer,
      growing: previous?.id === rendition.id &&
        (buffer - previous.seconds) * 1000 >= adaptiveVod.minTranscodeBufferGrowthMs,
    };
  }

  needsStartup(rendition: Rendition) {
    return this.expensive && !this.loadedRenditions.has(rendition.id);
  }

  holdAfterStall(now: number) {
    this.holdUntil = now + adaptiveVod.holdAfterStallMs;
    this.bufferObservation = undefined;
  }

  openVod(ladder: Rendition[], history: VodThroughputHistory) {
    return ladder.find(r => r.id === this.manual) ?? openingRendition(ladder, history.read(), history.unmetered);
  }

  chooseVod(
    ladder: Rendition[], current: Rendition, buffer: number, estimate: ReturnType<BandwidthEstimator['vod']>,
    dropRatio: number, now: number,
  ): Rendition {
    const sorted = [...ladder].sort((a, b) => a.bandwidth - b.bandwidth);
    const manual = sorted.find(r => r.id === this.manual);
    if (manual) return manual;
    const next = sorted.find(r => r.bandwidth > current.bandwidth);
    const bufferMs = buffer * 1000;
    const growing = !this.expensive ||
      (this.bufferObservation?.id === current.id && this.bufferObservation.growing);
    if (next && growing && now >= this.holdUntil && dropRatio <= 0.01) {
      const fast = sorted.filter(r => r.bandwidth <= estimate.fast).at(-1);
      const safeBuffer = fast && this.needsStartup(fast)
        ? adaptiveVod.unopenedUpgradeBufferMs : adaptiveVod.fastUpgradeBufferMs;
      if (fast && fast.bandwidth > current.bandwidth && bufferMs >= safeBuffer) return fast;
      if (bufferMs >= adaptiveVod.upgradeBufferMs && next.bandwidth <= estimate.sustained) return next;
    }
    if (dropRatio > 0.05 || (estimate.downgrade > 0 && current.bandwidth > estimate.downgrade)) {
      const budget = dropRatio > 0.05 ? current.bandwidth - 1 : estimate.downgrade;
      const lower = sorted.filter(r => r.bandwidth < current.bandwidth && r.bandwidth <= budget &&
        (!this.needsStartup(r) || bufferMs < adaptiveVod.unopenedUpgradeBufferMs) &&
        (!this.expensive || !r.height || r.height !== current.height ||
          budget * adaptiveVod.sameHeightDowngradeMargin < current.bandwidth)).at(-1);
      if (lower) {
        this.holdAfterStall(now);
        return lower;
      }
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
