import { expect, test } from 'bun:test';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';
import { performanceReadings, performanceRows, pinnedReadings, readingSource, sameReadings, statsCardPlace } from '../src/widgets/player/performance';
import { present } from '../src/widgets/player/present';

const plan = { sessionId: 's', sourceGeneration: 2, seekGeneration: 3, paths: [], audioTracks: [], subtitleTracks: [] } as unknown as PlaybackPlan;
const identity = { sessionId: 's', sourceGeneration: 2, seekGeneration: 3 };
const none = { currentBitrateBps: null, throughputBps: null, bufferAheadSeconds: null, droppedFrames: null, totalFrames: null };
const report = (fields: Partial<Snapshot>) =>
  ({ ...identity, ...none, throughputHistory: [], capabilities: {}, ...fields }) as unknown as Snapshot;
const shown = (snapshot: Snapshot) => performanceRows(pinnedReadings(plan, snapshot)).map(row => [row.key, row.value]);

// What each engine fills in at this revision (see the engine table in the pull request).
test('each engine shows only the readings it reports', () => {
  expect(shown(report({ currentBitrateBps: 8_400_000, throughputBps: 41_200_000, bufferAheadSeconds: 24.5, droppedFrames: 3, totalFrames: 4_312 })))
    .toEqual([['bitrate', '8.4 Mbps'], ['throughput', '41.2 Mbps'], ['buffer', '24.5 sec'], ['dropped', '3 of 4,312']]);
  // Android: the format's bitrate, the buffer and decoder counters; no throughput.
  expect(shown(report({ currentBitrateBps: 20_000_000, bufferAheadSeconds: 50, droppedFrames: 0, totalFrames: 1_200 })))
    .toEqual([['bitrate', '20 Mbps'], ['buffer', '50 sec'], ['dropped', '0 of 1,200']]);
  // Apple: a confirmed HLS variant's bitrate and the buffer only.
  expect(shown(report({ currentBitrateBps: 6_000_000, bufferAheadSeconds: 12 }))).toEqual([['bitrate', '6 Mbps'], ['buffer', '12 sec']]);
  // Windows and Linux: the buffer and a drop count without a total.
  expect(shown(report({ bufferAheadSeconds: 30, droppedFrames: 12 }))).toEqual([['buffer', '30 sec'], ['dropped', '12']]);
  // Vega: the variant's bandwidth, the estimated bandwidth and the buffer.
  expect(shown(report({ currentBitrateBps: 5_000_000, throughputBps: 18_000_000, bufferAheadSeconds: 9 })))
    .toEqual([['bitrate', '5 Mbps'], ['throughput', '18 Mbps'], ['buffer', '9 sec']]);
});

test('a reported zero is kept and a missing reading is never a zero', () => {
  expect(performanceReadings(report({ droppedFrames: 0, bufferAheadSeconds: 0 }))).toEqual({ bitrate: '', throughput: '', buffer: '0 sec', dropped: '0' });
  expect(performanceReadings(report({ currentBitrateBps: 0, throughputBps: Number.NaN }))).toEqual({ bitrate: '', throughput: '', buffer: '', dropped: '' });
  expect(performanceRows(performanceReadings(report({})))).toEqual([]);
});

test('a snapshot from another session or source, or a failed source, shows nothing; one from before a seek keeps the rows', () => {
  const full = { currentBitrateBps: 8_000_000, bufferAheadSeconds: 10, droppedFrames: 1, totalFrames: 10 };
  expect(shown(report(full))).toHaveLength(3);
  for (const stale of [{ sessionId: 'old' }, { sourceGeneration: 1 }]) {
    expect(shown(report({ ...full, ...stale }))).toEqual([]);
  }
  // The old report cannot replace the last confirmed rows during a quick seek.
  const before = pinnedReadings(plan, report(full));
  const seek = { ...plan, seekGeneration: 4 };
  const waiting = pinnedReadings(seek, report({ ...full, bufferAheadSeconds: 99 }), before);
  expect(performanceRows(waiting)).toEqual(performanceRows(before));
  expect(pinnedReadings(seek, report({ ...full, bufferAheadSeconds: 99, seekGeneration: 4 }), waiting).buffer).toBe('99 sec');
  expect(performanceRows(pinnedReadings(null, report(full)))).toEqual([]);
  expect(performanceRows(pinnedReadings({ ...plan, sourceFailure: 'version_unavailable' } as PlaybackPlan, report(full), before))).toEqual([]);
  // What empties the card at once: another session or source, never a seek.
  expect(readingSource({ ...plan, seekGeneration: 9 } as PlaybackPlan)).toBe(readingSource(plan));
  expect(readingSource({ ...plan, sourceGeneration: 3 } as PlaybackPlan)).not.toBe(readingSource(plan));
});

test('Playback info shows the same readings, a drop count without a total included', () => {
  const snapshot = report({ currentBitrateBps: 8_400_000, bufferAheadSeconds: 30, droppedFrames: 12 });
  const stats = present(plan, snapshot).stats;
  expect({ bitrate: stats.bitrate, throughput: stats.throughput, buffer: stats.buffer, dropped: stats.dropped })
    .toEqual(performanceReadings(snapshot));
  expect(stats.dropped).toBe('12');
});

test('large readings keep every digit', () => {
  expect(performanceReadings(report({ currentBitrateBps: 187_300_000, droppedFrames: 1_234, totalFrames: 172_800 })))
    .toMatchObject({ bitrate: '187.3 Mbps', dropped: '1,234 of 172,800' });
});

test('readings compare by what they draw', () => {
  const a = performanceReadings(report({ bufferAheadSeconds: 10.04 }));
  expect(sameReadings(a, performanceReadings(report({ bufferAheadSeconds: 10.01 })))).toBe(true);
  expect(sameReadings(a, performanceReadings(report({ bufferAheadSeconds: 10.2 })))).toBe(false);
});

test('the card goes below every occupied rectangle in its columns, and ignores the rest', () => {
  const card = { left: 12, right: 200, height: 87 };
  const place = (occupied: Parameters<typeof statsCardPlace>[2]) => statsCardPlace(80, card, occupied, 10, 700);
  // A phone's full-width alert at the top: below it.
  expect(place([{ left: 12, top: 18, right: 388, bottom: 140 }])).toBe(150);
  // An alert in the other corner, something above the card's place, or nothing: it stays.
  expect(place([{ left: 600, top: 18, right: 900, bottom: 140 }])).toBe(80);
  expect(place([{ left: 0, top: 0, right: 400, bottom: 60 }])).toBe(80);
  expect(place([null, undefined])).toBe(80);
  // A top-left overlay surface (the score bug) and then a notice under it: below both, whatever their order.
  expect(place([{ left: 60, top: 150, right: 340, bottom: 190 }, { left: 30, top: 70, right: 300, bottom: 140 }])).toBe(200);
});

test('with no room above the controls the card steps aside: alerts down its columns, or the paused cast', () => {
  // A short frame: 280 pt above the controls, an 87 pt card below the top bar at 40, alerts stacked over its columns.
  const card = { left: 16, right: 200, height: 87 };
  const alert = (index: number) => ({ left: 16, top: 18 + index * 113, right: 384, bottom: 121 + index * 113 });
  const alerts = (count: number) => Array.from({ length: count }, (_, index) => alert(index));
  expect(statsCardPlace(40, card, alerts(0), 10, 280)).toBe(40);
  expect(statsCardPlace(40, card, alerts(1), 10, 280)).toBe(131);
  expect(statsCardPlace(40, card, alerts(2), 10, 280)).toBeNull();
  // A landscape phone, paused: the cast strip (82 to 138 here) stands where the card's foot would be, and
  // there is no room under it above the controls (at 220).
  const cast = { left: 40, top: 82, right: 418, bottom: 138 };
  expect(statsCardPlace(40, card, [cast], 10, 220)).toBeNull();
  // A strip further down leaves the card its place.
  expect(statsCardPlace(40, card, [{ ...cast, top: 200, bottom: 256 }], 10, 280)).toBe(40);
});

test('Windows waiting reports keep the last rows across repeated seeks until landing', () => {
  const before = pinnedReadings(plan, report({ bufferAheadSeconds: 20, droppedFrames: 3 }));
  const seek = { ...plan, seekGeneration: 4 };
  const waiting = pinnedReadings(seek, report({ seekGeneration: 4, state: 'loading' }), before);
  expect(performanceRows(waiting)).toEqual(performanceRows(before));
  const again = { ...seek, seekGeneration: 5 };
  const pending = report({ seekGeneration: 5, state: 'buffering', seekTarget: 80 });
  expect(performanceRows(pinnedReadings(again, pending, waiting))).toEqual(performanceRows(before));
  expect(pinnedReadings(again, report({ seekGeneration: 5, bufferAheadSeconds: 0, droppedFrames: 4 }), waiting))
    .toMatchObject({ buffer: '0 sec', dropped: '4' });
  const next = { ...again, sourceGeneration: 3 };
  expect(performanceRows(pinnedReadings(next, { ...pending, sourceGeneration: 3 }, before))).toEqual([]);
});

test('Linux can still report playing and a drop count on the seek tick without a buffer', () => {
  const before = pinnedReadings(plan, report({ bufferAheadSeconds: 20, droppedFrames: 3 }));
  const seek = { ...plan, seekGeneration: 4 };
  const tick = report({ seekGeneration: 4, state: 'playing', droppedFrames: 3 });
  const pending = pinnedReadings(seek, tick, before);
  expect(pending.buffer).toBe('20 sec');
  const landed = pinnedReadings(seek, { ...tick, bufferAheadSeconds: 30 }, pending);
  expect(landed.buffer).toBe('30 sec');
  expect(pinnedReadings(seek, tick, landed).buffer).toBe('');
});

test('a stalled Windows seek drops pending rows on the third refresh and accepts a late zero', () => {
  const seek = { ...plan, seekGeneration: 4 };
  const pending = report({ seekGeneration: 4, state: 'buffering', seekTarget: 80 });
  let sample = pinnedReadings(plan, report({ bufferAheadSeconds: 20, droppedFrames: 3 }));
  for (let tick = 1; tick <= 30; tick++) {
    sample = pinnedReadings(seek, pending, sample);
    expect(performanceRows(sample)).toHaveLength(tick <= 2 ? 2 : 0);
  }
  expect(pinnedReadings(seek, { ...pending, bufferAheadSeconds: 0 }, sample).buffer).toBe('0 sec');
});

test('an old report, no report and a repeated seek spend the same allowance per missing row', () => {
  const old = report({ bufferAheadSeconds: 20, droppedFrames: 3 });
  const seek = { ...plan, seekGeneration: 4 };
  const again = { ...plan, seekGeneration: 5 };
  const first = pinnedReadings(seek, old, pinnedReadings(plan, old));
  const second = pinnedReadings(seek, null, first);
  expect(second.buffer).toBe('20 sec');
  const partial = report({ seekGeneration: 5, state: 'playing', droppedFrames: 4 });
  const third = pinnedReadings(again, partial, second);
  expect(third).toMatchObject({ buffer: '', dropped: '4' });
  expect(pinnedReadings(again, { ...partial, bufferAheadSeconds: 30 }, third).buffer).toBe('30 sec');
});
