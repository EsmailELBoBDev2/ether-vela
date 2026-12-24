import type { PlaybackPath, PlaybackPlan } from './wire';

/** What a player snapshot says about delivery (the player API's Snapshot fields that matter). */
export interface DeliverySample {
  sessionId?: string | null;
  sourceGeneration?: number;
  seekGeneration?: number;
  state?: string;
  seekTarget?: number | null;
  preparation?: string | null;
  /** Media bytes received so far by this engine (Snapshot.loadProgress on Android); only growth counts. */
  loadProgress?: number | null;
  bufferAheadSeconds?: number | null;
  /** Where playback stands (seconds) and how fast it moves: a jump the clock does not explain is a seek. */
  position?: number | null;
  speed?: number | null;
}

interface Mark { at: number; bytes: number | null; state: string; ahead: number | null; position: number | null }

export interface DeliveryWatch {
  /** `session:source:seek`: evidence belongs to one source at one seek. */
  key: string;
  /** When playback first played at these generations (ms), or null before it has. */
  playedAt: number | null;
  /** Start and most recent wait of the current stretch of recurring buffering. */
  stalling: { since: number; last: number } | null;
  /** Snapshots in the last WINDOW_MS, oldest first. */
  marks: Mark[];
}

/** How far back the evidence reaches. */
export const WINDOW_MS = 60_000;
/** Playing this long at the generations, at least, before a step: one hiccup after a start is not a verdict. */
export const EVIDENCE_MS = 30_000;
/** Time to give Ether after a stretch of recurring stalls begins. */
export const SERVER_HANDOFF_GRACE_MS = 45_000;
/** Ether's repeat-buffering window. A recovery this long starts a new stretch. */
const SERVER_HANDOFF_EPISODE_WINDOW_MS = 30_000;
/** Waits for media (after playing) in the window, and the share of the wanted time they took, that make a stall. */
export const STALLS = 2;
export const STALLED_SHARE = 0.2;
/** Only measure while the player is short of playable media and actively receiving bytes. */
const STARVED_BUFFER_SECONDS = 5;
const MIN_DOWNLOAD_MS = 5_000;
const MAX_SAMPLE_GAP_MS = 2_000;
const MEASURE_MS = 30_000;
const RECOVERY_MS = 60_000;
export const TV_DESKTOP_FLOOR_BPS = 2_500_000;
/** Recovery needs room for transcode peaks and network variation. */
export const HEADROOM = 0.65;
/** A position this far ahead of what the clock explains, or this far behind where it was, is a seek (a wait
 * only ever holds the position still). */
const SEEK_AHEAD_SECONDS = 2;
const SEEK_BACK_SECONDS = 1;

export function deliveryWatch(): DeliveryWatch {
  return { key: '', playedAt: null, stalling: null, marks: [] };
}

const keyOf = (s: DeliverySample) => `${s.sessionId ?? ''}:${s.sourceGeneration ?? 0}:${s.seekGeneration ?? 0}`;
const finite = (value: number | null | undefined): number | null => typeof value === 'number' && Number.isFinite(value) ? value : null;

/** Whether the position moved since the last mark in a way playing does not: a seek the engine made itself. */
function seeked(last: Mark | undefined, position: number | null, speed: number | null, now: number): boolean {
  if (!last || last.position === null || position === null) return false;
  const moved = position - last.position;
  const explained = Math.max(0, now - last.at) / 1000 * (speed !== null && speed > 0 ? speed : 1);
  return moved > explained + SEEK_AHEAD_SECONDS || moved < -SEEK_BACK_SECONDS;
}

/** Fold a snapshot in. */
export function heardDelivery(watch: DeliveryWatch, sample: DeliverySample, now: number): DeliveryWatch {
  const key = keyOf(sample);
  const state = sample.preparation || sample.seekTarget != null ? 'loading' : sample.state ?? 'loading';
  const position = finite(sample.position);
  const previous = watch.marks.at(-1);
  const fresh = key !== watch.key || seeked(previous, position, finite(sample.speed), now)
    || state === 'loading' || state === 'paused' || state === 'recovering';
  const bytes = finite(sample.loadProgress);
  const mark: Mark = { at: now, bytes, state, ahead: finite(sample.bufferAheadSeconds), position };
  const marks = (fresh ? [] : watch.marks).filter(m => now - m.at <= WINDOW_MS);
  marks.push(mark);
  const playedAt = fresh ? (state === 'playing' ? now : null) : watch.playedAt ?? (state === 'playing' ? now : null);
  let stalling = fresh ? null : watch.stalling;
  if (!fresh && state === 'buffering' && previous?.state === 'playing') {
    const since = stalling && now - stalling.last < SERVER_HANDOFF_EPISODE_WINDOW_MS ? stalling.since : now;
    stalling = { since, last: now };
  } else if (stalling && (state === 'buffering' || previous?.state === 'buffering')) {
    stalling = { ...stalling, last: now };
  } else if (stalling && now - stalling.last >= SERVER_HANDOFF_EPISODE_WINDOW_MS) {
    stalling = null;
  }
  return { key, playedAt, stalling, marks };
}

export interface DeliveryEvidence {
  /** Waits for media after playing, in the window. */
  stalls: number;
  /** Their share of the time the viewer wanted playback (playing or waiting). */
  stalledShare: number;
  /** Received bits per second while the player was loading (its buffer short of full), or null if unmeasured. */
  throughputBps: number | null;
}

/** What the window shows, from when the session first played at these generations. */
export function deliveryEvidence(watch: DeliveryWatch, now = watch.marks.at(-1)?.at ?? 0): DeliveryEvidence {
  let stalls = 0, stalled = 0, wanted = 0;
  const played = watch.playedAt;
  for (let i = 1; i < watch.marks.length; i++) {
    const before = watch.marks[i - 1]!, mark = watch.marks[i]!;
    if (played === null || before.at < played) continue;
    const span = mark.at - before.at;
    if (before.state === 'buffering' || before.state === 'playing') wanted += span;
    if (before.state === 'buffering' && hungry(before)) stalled += span;
    if (mark.state === 'buffering' && hungry(mark) && before.state === 'playing') stalls++;
  }
  return {
    stalls,
    stalledShare: wanted > 0 ? stalled / wanted : 0,
    throughputBps: measuredThroughput(watch, now),
  };
}

/** A path's rate in bits per second: its quality's average (else peak), the top rung it lists, or its file's
 * size over the plan's duration; null when unknown. */
export function pathRate(path: PlaybackPath, durationSeconds?: number): number | null {
  const quality = path.quality;
  if (quality) return quality.averageBitrate ?? quality.bitrate;
  const top = Math.max(0, ...path.qualities.map(q => q.averageBitrate ?? q.bitrate));
  if (top > 0) return top;
  if (path.byteLength && durationSeconds && durationSeconds > 0) return (path.byteLength * 8) / durationSeconds;
  return null;
}

function hungry(mark: Mark): boolean {
  return (mark.state === 'playing' || mark.state === 'buffering') && mark.ahead !== null && mark.ahead < STARVED_BUFFER_SECONDS;
}

/** Recent received-byte rate after playback starts, while the buffer is low and bytes are arriving. */
export function measuredThroughput(watch: DeliveryWatch, now: number): number | null {
  return measuredDeliveryBody(watch, now)?.bps ?? null;
}

export function measuredDeliveryBody(watch: DeliveryWatch, now: number): { bytes: number; bps: number } | null {
  const latest = watch.marks.at(-1);
  if (watch.playedAt === null || !latest || !hungry(latest) || now - latest.at > MAX_SAMPLE_GAP_MS) return null;
  let bits = 0, loading = 0, lastDownload = -Infinity;
  // The mark the bytes last grew at. Apple's player counts them once a second under reports four times as
  // frequent, so growth is measured from the growth before it, not from the report just before it.
  let from: Mark | null = null;
  let opening = true;
  for (let i = 1; i < watch.marks.length; i++) {
    const before = watch.marks[i - 1]!, mark = watch.marks[i]!;
    const gap = mark.at - before.at;
    if (before.at < watch.playedAt || now - before.at > MEASURE_MS || gap < 0 || gap > MAX_SAMPLE_GAP_MS
      || !hungry(before) || !hungry(mark) || before.bytes === null || mark.bytes === null || mark.bytes < before.bytes) {
      from = null;
      opening = true;
      continue;
    }
    if (mark.bytes === before.bytes) {
      opening = false;
      continue;
    }
    // Growth straight after the first report is steady arrival. After a flat report the bytes may have been
    // arriving since before the window, so that growth only marks where to measure from.
    if (opening && gap > 0) from = before;
    opening = false;
    if (from && mark.at - from.at <= MAX_SAMPLE_GAP_MS) {
      bits += (mark.bytes - from.bytes!) * 8;
      loading += mark.at - from.at;
    }
    from = mark;
    lastDownload = mark.at;
  }
  if (loading < MIN_DOWNLOAD_MS || now - lastDownload > MAX_SAMPLE_GAP_MS) return null;
  const bps = Math.round(bits / (loading / 1000));
  return bps > 0 && bps <= 10_000_000_000 ? { bytes: bits / 8, bps } : null;
}

export type StepDown =
  | { pathId: string; rateBps: number; throughputBps: number; adaptive?: undefined }
  | { pathId: string; adaptive: true; throughputBps: number };

export interface StepOptions {
  adaptive?: boolean;
  serverHandoff?: boolean;
  viewerChose?: boolean;
  minimumRateBps?: number;
}

/** The plan's adaptive HLS path offered beside what plays (a multi-variant master the player adapts across, Ether
 * 0.3.25 `adaptive`), or undefined. */
export function adaptivePath(plan: PlaybackPlan | null): PlaybackPath | undefined {
  return plan?.paths?.find(path => path.id !== plan.selectedPathId && path.transport === 'hls' && path.adaptive === true
    && (path.readiness === 'ready' || path.readiness === 'on-demand'));
}

function sameGenerations(watch: DeliveryWatch, plan: PlaybackPlan): boolean {
  return watch.key === `${plan.sessionId}:${plan.sourceGeneration}:${plan.seekGeneration}`;
}

function switchable(path: PlaybackPath): boolean {
  return path.readiness === 'ready' || path.readiness === 'on-demand';
}

/** Move one known fixed rung at a time. A bare bitrate ceiling can skip the entire ladder. */
export function stepDown(watch: DeliveryWatch, plan: PlaybackPlan | null, now: number, options: StepOptions = {}): StepDown | null {
  if (!plan || plan.live || options.adaptive || options.viewerChose || watch.playedAt === null || now - watch.playedAt < EVIDENCE_MS) return null;
  if (!sameGenerations(watch, plan)) return null;
  const evidence = deliveryEvidence(watch, now);
  if (evidence.stalls < STALLS || evidence.stalledShare < STALLED_SHARE || !watch.stalling
    || now - watch.stalling.last >= SERVER_HANDOFF_EPISODE_WINDOW_MS) return null;
  if (options.serverHandoff && plan.serverHandoff === 'pending'
    && now - watch.stalling.since < SERVER_HANDOFF_GRACE_MS) return null;
  const { throughputBps } = evidence;
  if (throughputBps === null) return null;
  const selected = plan.paths.find(path => path.id === plan.selectedPathId);
  const current = selected ? pathRate(selected, plan.durationSeconds) : null;
  if (current !== null && current <= throughputBps) return null;
  const ladder = plan.paths.filter(path => path.kind === 'transcode' && path.quality && switchable(path)
    && (!selected?.sourceId || !path.sourceId || selected.sourceId === path.sourceId)
    && (!selected?.timelineId || !path.timelineId || selected.timelineId === path.timelineId)
    && (selected?.edition ?? '') === (path.edition ?? ''));
  const next = current === null ? undefined : ladder
    .map(path => ({ path, rate: pathRate(path)! }))
    .filter(offer => offer.path.id !== plan.selectedPathId && offer.rate > 0 && offer.rate < current
      && offer.rate >= (options.minimumRateBps ?? 0))
    .sort((a, b) => b.rate - a.rate)[0];
  if (next) return { pathId: next.path.id, rateBps: next.rate, throughputBps };
  // Without fixed rungs, an uncapped adaptive master can still manage its own quality.
  const adaptive = ladder.length === 0 ? adaptivePath(plan) : undefined;
  return adaptive ? { pathId: adaptive.id, adaptive: true, throughputBps } : null;
}

function fixedRung(path: PlaybackPath): boolean {
  return path.kind === 'transcode' && !!path.quality && !path.original && !path.adaptive && switchable(path);
}

/** Restore a fixed rung left by step-down after a stall-free minute with enough room for it. */
export function recoveredPath(watch: DeliveryWatch, plan: PlaybackPlan, previousPathId: string, now: number): string | null {
  if (plan.live || plan.selectedPathId === previousPathId || !sameGenerations(watch, plan) || watch.playedAt === null || now - watch.playedAt < RECOVERY_MS
    || watch.marks.at(-1)?.state !== 'playing' || watch.marks.some(mark => mark.state === 'buffering')) return null;
  if (!plan.paths.some(path => path.id === plan.selectedPathId && fixedRung(path))) return null;
  const previous = plan.paths.find(path => path.id === previousPathId && fixedRung(path));
  const rate = previous ? pathRate(previous, plan.durationSeconds) : null;
  const throughput = measuredThroughput(watch, now);
  return rate !== null && throughput !== null && rate <= throughput * HEADROOM ? previousPathId : null;
}

/** The explicit HLS path flag delegates rendition selection to the player.
 * A server may offer other qualities or be preparing a handoff while it still owns the selected path.
 */
export function playerAdapts(plan: PlaybackPlan | null, pathId = plan?.selectedPathId): boolean {
  const path = plan?.paths?.find(candidate => candidate.id === pathId);
  return path?.transport === 'hls' && path.adaptive === true;
}
