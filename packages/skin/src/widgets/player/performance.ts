// The performance readings Playback info and the pinned stats share: the bitrate, the measured
// connection, the buffer ahead and the dropped frames. Engines report different sets (a reading
// they do not report is null), so a missing reading stays empty and is never drawn as zero; a
// reported zero is kept. Pure: no React, no clock.
import { msg, number, second } from '@vela/core';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';
import { belongs } from './bar-facts';

export interface PerformanceReadings {
  bitrate: string;
  throughput: string;
  buffer: string;
  dropped: string;
}

/** How often the pinned stats read the engine's latest report. */
export const STATS_READ_MS = 1000;

const NONE: PerformanceReadings = { bitrate: '', throughput: '', buffer: '', dropped: '' };

/** A rate in megabits a second ("8.4 Mbps"), or empty when unknown. */
export function rate(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps) || bps <= 0) return '';
  return `${number(bps / 1e6, { maximumFractionDigits: 1 })} Mbps`;
}

export function performanceReadings(snapshot: Snapshot | null): PerformanceReadings {
  if (!snapshot) return NONE;
  const ahead = snapshot.bufferAheadSeconds;
  const dropped = snapshot.droppedFrames;
  const decoded = snapshot.totalFrames;
  return {
    bitrate: rate(snapshot.currentBitrateBps),
    throughput: rate(snapshot.throughputBps),
    buffer: ahead == null || !Number.isFinite(ahead) ? '' : second(ahead, 1),
    // Some engines count drops without a total: the count alone is still a confirmed reading.
    dropped: dropped == null ? ''
      : decoded == null ? number(dropped)
        : msg('data.frameCount', { dropped: number(dropped), decoded: number(decoded) }),
  };
}

type ReadingKey = keyof PerformanceReadings;
type PinnedReadings = PerformanceReadings & {
  source: string;
  seek: number;
  pending: Partial<Record<ReadingKey, number>>;
};
const EMPTY: PinnedReadings = { ...NONE, source: '', seek: -1, pending: {} };
const keys = Object.keys(NONE) as ReadingKey[];
// Two one-second refreshes cover a seek tick and the next report even on a one-second engine clock.
const SEEK_GRACE_TICKS = 2;

export function pinnedReadings(plan: PlaybackPlan | null, snapshot: Snapshot | null, previous: PinnedReadings = EMPTY): PinnedReadings {
  if (!plan || plan.sourceFailure) return EMPTY;
  if (snapshot && (snapshot.sessionId !== plan.sessionId || snapshot.sourceGeneration !== plan.sourceGeneration)) return EMPTY;
  const source = readingSource(plan);
  const last = previous.source === source ? previous : EMPTY;
  const next: PinnedReadings = {
    ...(belongs(snapshot, plan) ? performanceReadings(snapshot) : NONE),
    source, seek: plan.seekGeneration, pending: {},
  };
  // Charge each missing row even if the engine still reports the old generation. Another
  // seek cannot renew the allowance. A confirmed value ends it, including a reported zero.
  for (const key of keys) {
    if (next[key] || !last[key]) continue;
    const ticks = last.pending[key] ?? (last.seek !== next.seek ? 0 : undefined);
    if (ticks === undefined || ticks >= SEEK_GRACE_TICKS) continue;
    next[key] = last[key];
    next.pending[key] = ticks + 1;
  }
  return next;
}

/** What a plan's readings belong to: a new value empties the card at once (another episode or source). */
export const readingSource = (plan: PlaybackPlan | null) => plan ? `${plan.sessionId}:${plan.sourceGeneration}` : '';

/** The readings in the order the pinned stats draw them, each with its label; empty ones left out. */
export function performanceRows(readings: PerformanceReadings): { key: keyof PerformanceReadings; label: string; value: string }[] {
  const rows = [
    { key: 'bitrate', label: msg('player.info.bitrate'), value: readings.bitrate },
    { key: 'throughput', label: msg('player.info.connection'), value: readings.throughput },
    { key: 'buffer', label: msg('player.info.buffer'), value: readings.buffer },
    { key: 'dropped', label: msg('player.info.dropped'), value: readings.dropped },
  ] as const;
  return rows.filter(row => row.value !== '');
}

export function sameReadings(a: PerformanceReadings, b: PerformanceReadings): boolean {
  return a.bitrate === b.bitrate && a.throughput === b.throughput && a.buffer === b.buffer && a.dropped === b.dropped;
}

export interface Occupied { left: number; top: number; right: number; bottom: number }

/**
 * Where the pinned card goes: from `top` (below the top bar's place) down past every occupied rectangle it
 * would cover in its columns (alert toasts, the player's notice, a corner overlay, the paused cast), or null
 * when that leaves it no room above `limit` (the controls' reach): it then steps aside until there is room.
 * Each actionable surface that can share the card's columns is one entry in `occupied`.
 */
export function statsCardPlace(top: number, card: { left: number; right: number; height: number },
  occupied: readonly (Occupied | null | undefined)[], gap: number, limit: number): number | null {
  const columns = occupied.filter((other): other is Occupied => !!other && other.right > card.left && other.left < card.right)
    .sort((a, b) => a.top - b.top);
  let at = top;
  for (let moved = true; moved;) {
    moved = false;
    for (const other of columns) {
      if (other.bottom > at && other.top < at + card.height) {
        at = other.bottom + gap;
        moved = true;
      }
    }
  }
  return at + card.height <= limit ? at : null;
}
