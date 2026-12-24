import { expect, test } from 'bun:test';
import { adaptiveVodPolicy } from '../src/adaptive-vod';
import { adaptivePath, deliveryEvidence, deliveryWatch, heardDelivery, measuredThroughput, pathRate, playerAdapts, recoveredPath, SERVER_HANDOFF_GRACE_MS, stepDown, TV_DESKTOP_FLOOR_BPS, type DeliverySample, type DeliveryWatch } from '../src/delivery';
import type { PlaybackPath, PlaybackPlan } from '../src/wire';

const transcode = (id: string, average: number, peak = average * 1.2): PlaybackPath => ({
  id, kind: 'transcode', transport: 'hls', readiness: 'on-demand', mimeType: 'application/vnd.apple.mpegurl',
  quality: { width: 1920, height: 1080, bitrate: peak, averageBitrate: average }, qualities: [], boundaries: [],
} as PlaybackPath);

/** The lab's 1080p remux (about 25 Mbit/s) with its server transcodes. */
const plan = (extra: Partial<PlaybackPlan> = {}): PlaybackPlan => ({
  sessionId: 's1', revision: 3, state: 'playing', positionSeconds: 0, durationSeconds: 6106, sourceGeneration: 1, seekGeneration: 1,
  selectedPathId: 'primary', audioTracks: [], subtitleTracks: [], selectedSubtitleTrackId: null, chapters: [], fallback: { state: 'idle' },
  paths: [
    { id: 'primary', kind: 'remux', transport: 'hls', readiness: 'ready', url: 'u', mimeType: 'application/vnd.apple.mpegurl', boundaries: [],
      qualities: [{ id: 'base', width: 1920, height: 1080, bitrate: 25_000_000, videoCodec: '', url: 'u' }] } as PlaybackPath,
    transcode('quality-1080p20000k', 20_640_000), transcode('quality-1080p12000k', 12_640_000),
    transcode('quality-1080p8000k', 8_640_000), transcode('quality-720p4000k', 4_640_000),
  ],
  ...extra,
} as PlaybackPlan);

/** Snapshots four times a second: `playing` and `waiting` seconds alternating, `bps` arriving while loading. */
function feed(watch: DeliveryWatch, from: number, seconds: number, pattern: (t: number) => DeliverySample['state'], bps: number, ahead = 2, extra: Partial<DeliverySample> = {}) {
  let bytes = (watch.marks.at(-1)?.bytes ?? 0);
  for (let ms = 0; ms <= seconds * 1000; ms += 250) {
    bytes += (bps / 8) * 0.25;
    watch = heardDelivery(watch, { sessionId: 's1', sourceGeneration: 1, seekGeneration: 1, state: pattern(ms / 1000), loadProgress: bytes, bufferAheadSeconds: ahead, seekTarget: null, ...extra }, from + ms);
  }
  return watch;
}
/** A starved remux: plays 2 s, waits 2 s. */
const starved = (t: number) => (Math.floor(t / 2) % 2 === 0 ? 'playing' : 'buffering');

test('a starved remux steps down one rung even if several lower rungs fit', () => {
  const watch = feed(deliveryWatch(), 0, 45, starved, 18_000_000);
  const evidence = deliveryEvidence(watch);
  expect(evidence.stalls).toBeGreaterThanOrEqual(2);
  expect(evidence.stalledShare).toBeGreaterThan(0.4);
  expect(Math.round(evidence.throughputBps! / 1e6)).toBe(18);
  expect(stepDown(watch, plan(), 45_000)).toEqual({ pathId: 'quality-1080p20000k', rateBps: 20_640_000, throughputBps: 18_000_000 });
});

test('no step without enough evidence: early, few waits, or a short share', () => {
  // Under EVIDENCE_MS of playing at these generations.
  expect(stepDown(feed(deliveryWatch(), 0, 20, starved, 18_000_000), plan(), 20_000)).toBeNull();
  // One wait in a minute of playing.
  const once = feed(deliveryWatch(), 0, 50, t => (t > 20 && t < 23 ? 'buffering' : 'playing'), 30_000_000);
  expect(stepDown(once, plan(), 50_000)).toBeNull();
  // Smooth playback with a full buffer.
  expect(stepDown(feed(deliveryWatch(), 0, 60, () => 'playing', 30_000_000, 45), plan(), 60_000)).toBeNull();
});

test('the wait of a start, a seek or a switch is never evidence', () => {
  // Loading before the first play does not count, nor waits under a seek in flight.
  let watch = feed(deliveryWatch(), 0, 20, () => 'loading', 18_000_000);
  watch = feed(watch, 20_250, 40, t => (t < 30 ? 'playing' : 'buffering'), 18_000_000, 2, {});
  expect(deliveryEvidence(watch).stalls).toBe(1);
  // New generations (a seek accepted, a switch) start over.
  const after = heardDelivery(watch, { sessionId: 's1', sourceGeneration: 1, seekGeneration: 2, state: 'buffering', loadProgress: 0 }, 61_000);
  expect(after.marks).toHaveLength(1);
  expect(after.playedAt).toBeNull();
  expect(stepDown(after, plan({ seekGeneration: 2 }), 61_000)).toBeNull();
});

test('a slow network below every transcode still steps down one rung', () => {
  const watch = feed(deliveryWatch(), 0, 45, starved, 3_000_000);
  expect(stepDown(watch, plan(), 45_000)).toMatchObject({ pathId: 'quality-1080p20000k' });
  // Already on the lowest transcode: nothing below it.
  const lowest = plan({ selectedPathId: 'quality-720p4000k' });
  expect(stepDown(watch, lowest, 45_000)).toBeNull();
  // A live plan is the live machinery's.
  expect(stepDown(watch, plan({ live: { mode: 'adaptive' } }), 45_000)).toBeNull();
});

test('bytes while the buffer is full say nothing of the network', () => {
  const watch = feed(deliveryWatch(), 0, 45, starved, 18_000_000, 45);
  expect(deliveryEvidence(watch).throughputBps).toBeNull();
  expect(stepDown(watch, plan(), 45_000)).toBeNull();
});

test('a path\'s rate: its quality, its top rung, or its size over the duration', () => {
  expect(pathRate(transcode('t', 8_640_000))).toBe(8_640_000);
  expect(pathRate(plan().paths[0]!)).toBe(25_000_000);
  expect(pathRate({ id: 'f', kind: 'direct', qualities: [], byteLength: 19_100_000_000 } as unknown as PlaybackPath, 6106)).toBeCloseTo(25_024_566, -3);
  expect(pathRate({ id: 'f', kind: 'direct', qualities: [] } as unknown as PlaybackPath)).toBeNull();
});

test('a plan without a ladder never guesses a bitrate cap', () => {
  const watch = feed(deliveryWatch(), 0, 45, starved, 1_230_000);
  expect(stepDown(watch, plan({ paths: [plan().paths[0]!] }), 45_000)).toBeNull();
});

test('only sustained low-buffer downloads after startup can be measured', () => {
  const speed = 12_000_000;
  const starting = feed(deliveryWatch(), 0, 38, () => 'buffering', speed, 0, { preparation: 'initial-buffer' });
  expect(measuredThroughput(starting, 38_000)).toBeNull();
  const playing = feed(starting, 38_250, 3, () => 'playing', speed);
  expect(measuredThroughput(playing, 41_250)).toBeNull();
  const active = feed(playing, 41_500, 5, () => 'playing', speed);
  expect(measuredThroughput(active, 46_500)).toBe(speed);
  expect(measuredThroughput(feed(active, 46_750, 8, () => 'playing', 1000, 45), 54_750)).toBeNull();
  expect(measuredThroughput(feed(active, 46_750, 8, () => 'paused', 1000), 54_750)).toBeNull();
  expect(measuredThroughput(feed(deliveryWatch(), 0, 45, starved, 0), 45_000)).toBeNull();
  expect(measuredThroughput(active, 80_000)).toBeNull();
});

test('a byte count that moves once a second is measured at its real speed', () => {
  // Apple's player: a report every quarter second and one more at each state change, bytes once a second.
  const speed = 13_700_000;
  let watch = deliveryWatch();
  for (let ms = 0; ms <= 45_000; ms += 250) {
    const sample = { sessionId: 's1', sourceGeneration: 1, seekGeneration: 1, state: starved(ms / 1000), bufferAheadSeconds: 1, seekTarget: null };
    const second = Math.floor(ms / 1000);
    if (ms % 1000 === 0) watch = heardDelivery(watch, { ...sample, loadProgress: Math.max(0, second - 1) * speed / 8 }, ms);
    watch = heardDelivery(watch, { ...sample, loadProgress: second * speed / 8 }, ms);
  }
  expect(measuredThroughput(watch, 45_000)).toBe(speed);
  expect(stepDown(watch, plan(), 45_000)).toMatchObject({ pathId: 'quality-1080p20000k', throughputBps: speed });
});

test('a TV or desktop never steps below its floor; handhelds can use the lower rung', () => {
  const source = plan({ selectedPathId: 'quality-720p4000k', paths: [
    ...plan().paths, transcode('low', 1_500_000), transcode('lowest', 800_000),
  ] });
  const watch = feed(deliveryWatch(), 0, 45, starved, 1_230_000);
  expect(stepDown(watch, source, 45_000)).toMatchObject({ pathId: 'low' });
  expect(stepDown(watch, source, 45_000, { minimumRateBps: TV_DESKTOP_FLOOR_BPS })).toBeNull();
});

test('a session can restore its previous rung after sustained recovery with headroom', () => {
  const source = plan({ selectedPathId: 'quality-1080p12000k' });
  const target = 'quality-1080p20000k';
  const playing = () => 'playing';
  expect(recoveredPath(feed(deliveryWatch(), 0, 59, playing, 50_000_000), source, target, 59_000)).toBeNull();
  expect(recoveredPath(feed(deliveryWatch(), 0, 65, playing, 28_000_000), source, target, 65_000)).toBeNull();
  expect(recoveredPath(feed(deliveryWatch(), 0, 65, playing, 50_000_000, 45), source, target, 65_000)).toBeNull();
  expect(recoveredPath(feed(deliveryWatch(), 0, 65, starved, 50_000_000), source, target, 65_000)).toBeNull();
  const smooth = feed(deliveryWatch(), 0, 65, playing, 50_000_000);
  expect(recoveredPath(smooth, source, target, 65_000)).toBe(target);
  expect(recoveredPath(smooth, source, 'primary', 65_000)).toBeNull();
  const master = { ...source.paths[1]!, id: 'adaptive', adaptive: true };
  const adaptive = { ...source, paths: [...source.paths, master] };
  expect(recoveredPath(smooth, { ...adaptive, selectedPathId: master.id }, target, 65_000)).toBeNull();
  expect(recoveredPath(smooth, adaptive, master.id, 65_000)).toBeNull();
  expect(recoveredPath(smooth, { ...source, sessionId: 'new-watch' }, target, 65_000)).toBeNull();
});

test('only an explicitly adaptive HLS path delegates its renditions to the player', () => {
  const initial = plan();
  const variants = [{ id: '720p', width: 1280, height: 720, bitrate: 4000000, videoCodec: 'avc1.64001f', url: '/720.m3u8' },
    { id: '1080p', width: 1920, height: 1080, bitrate: 8000000, videoCodec: 'avc1.640028', url: '/1080.m3u8' }];
  const legacy = { ...initial.paths[0]!, qualities: variants, initialRenditionId: '1080p' };
  const master = { ...legacy, id: 'adaptive', adaptive: true };
  const pending = plan({ paths: [legacy, master], serverHandoff: 'pending' });
  expect(playerAdapts(pending)).toBe(false);
  expect(adaptiveVodPolicy(pending)).toBeUndefined();
  expect(playerAdapts(pending, master.id)).toBe(true);
  expect(playerAdapts(pending, 'missing')).toBe(false);
  const handedOff = plan({ ...pending, selectedPathId: master.id, serverHandoff: 'completed' });
  expect(playerAdapts(handedOff)).toBe(true);
  expect(adaptiveVodPolicy(handedOff)).toBeDefined();
  expect(playerAdapts(null)).toBe(false);
});

test('adaptive video VOD exposes both abandon windows to the player', () => {
  const adaptive = plan({ paths: [{ ...plan().paths[0]!, adaptive: true }] });
  const policy = adaptiveVodPolicy(adaptive);
  expect(policy?.abandonAfterDurationMultiple).toBe(2);
  expect(policy?.coldStartMinMs).toBe(10_000);
  expect(policy?.coldStartTargetMultiple).toBe(3);
  expect(adaptiveVodPolicy({ ...adaptive, media: 'audio' })).toBeUndefined();
  expect(adaptiveVodPolicy(plan())).toBeUndefined();
});

test('an offered fixed ladder allows a one-rung change', () => {
  const watch = feed(deliveryWatch(), 0, 45, starved, 18_000_000);
  const master = { ...plan().paths[1]!, id: 'adaptive', kind: 'transcode', readiness: 'ready', url: 'u', adaptive: true, quality: undefined } as PlaybackPath;
  const offered = plan({ paths: [...plan().paths, master] });
  expect(stepDown(watch, offered, 45_000)).toEqual({ pathId: 'quality-1080p20000k', rateBps: 20_640_000, throughputBps: 18_000_000 });
  // Playing it already: the player adapts, nothing to step to.
  expect(stepDown(watch, plan({ paths: offered.paths, selectedPathId: 'adaptive' }), 45_000, { adaptive: playerAdapts(plan({ paths: offered.paths, selectedPathId: 'adaptive' })) })).toBeNull();
});

/** Apple's direct play at 1.2 Mbit/s (the lab check): a file it plays ~6 s and waits ~18 s for, with an adaptive master
 * offered beside it, and no bytes reported to measure the link by. */
const starvedFile = (t: number) => (t % 24 < 6 ? 'playing' : 'buffering');
const appleDirect = () => {
  const master = { ...plan().paths[1]!, id: 'adaptive-hls', kind: 'transcode', readiness: 'ready', url: 'u', adaptive: true, quality: undefined } as PlaybackPath;
  const primary = { id: 'primary', kind: 'direct', transport: 'file', readiness: 'ready', url: 'f', original: true, mimeType: 'video/x-matroska', qualities: [], boundaries: [] } as unknown as PlaybackPath;
  return plan({ paths: [primary, master] });
};
const unmeasured = (seconds: number, pattern: (t: number) => DeliverySample['state']) => {
  let watch = deliveryWatch();
  for (let ms = 0; ms <= seconds * 1000; ms += 250)
    watch = heardDelivery(watch, { sessionId: 's1', sourceGeneration: 1, seekGeneration: 1, state: pattern(ms / 1000), loadProgress: null, bufferAheadSeconds: 1, seekTarget: null }, ms);
  return watch;
};

test('without a fixed ladder, only measured stalls can move playback to an uncapped adaptive path', () => {
  const watch = unmeasured(60, starvedFile);
  expect(deliveryEvidence(watch).throughputBps).toBeNull();
  expect(stepDown(watch, appleDirect(), 60_000)).toBeNull();
  // A measured link is passed along with it.
  expect(stepDown(feed(deliveryWatch(), 0, 45, starved, 1_200_000), appleDirect(), 45_000)).toEqual({ pathId: 'adaptive-hls', adaptive: true, throughputBps: 1_200_000 });
  // Without an adaptive path, a fixed rung still needs a measurement to pick by.
  const fixedOnly = appleDirect(); fixedOnly.paths = fixedOnly.paths.filter(path => !path.adaptive);
  expect(stepDown(watch, fixedOnly, 60_000)).toBeNull();
});

test('the stall rule still holds for the adaptive takeover: early, smooth or one hiccup is no step', () => {
  // Under EVIDENCE_MS of playing.
  expect(stepDown(unmeasured(20, starvedFile), appleDirect(), 20_000)).toBeNull();
  // Smooth playback.
  expect(stepDown(unmeasured(60, () => 'playing'), appleDirect(), 60_000)).toBeNull();
  // One wait in the window.
  expect(stepDown(unmeasured(60, t => (t > 30 && t < 34 ? 'buffering' : 'playing')), appleDirect(), 60_000)).toBeNull();
  // An adaptive path the server cannot serve now is no target.
  const preparing = appleDirect(); preparing.paths = preparing.paths.map(path => (path.adaptive ? { ...path, readiness: 'preparing' } as PlaybackPath : path));
  expect(stepDown(unmeasured(60, starvedFile), preparing, 60_000)).toBeNull();
});

test('a quality the viewer chose is never overridden, however starved', () => {
  const watch = unmeasured(60, starvedFile);
  expect(stepDown(watch, appleDirect(), 60_000, { viewerChose: true })).toBeNull();
  expect(stepDown(feed(deliveryWatch(), 0, 45, starved, 18_000_000), plan(), 45_000, { viewerChose: true })).toBeNull();
});

test('the adaptive path is one offered beside what plays, ready or on demand', () => {
  expect(adaptivePath(appleDirect())?.id).toBe('adaptive-hls');
  expect(adaptivePath({ ...appleDirect(), selectedPathId: 'adaptive-hls' })).toBeUndefined();
  expect(adaptivePath(plan())).toBeUndefined();
  expect(adaptivePath(null)).toBeUndefined();
});

test('waits after seeks the engine makes itself (the TV chrome\'s 10 s steps) are not evidence; a starved stream still is', () => {
  // tx1-box, 2026-11-27: direct play on a healthy link, five 10 s steps 2-3 s apart and a scrub, each followed by a
  // 1-6 s refill at the same generations. Before, that read as six stalls and stepped a healthy original down.
  const at = (t: number) => t * 1000;
  let watch = deliveryWatch(), position = 0, bytes = 0, last = 0;
  const hear = (t: number, state: string, jump = 0) => {
    if (state === 'playing') position += t - last;
    position += jump;
    bytes += 500_000 * (t - last);
    last = t;
    watch = heardDelivery(watch, { sessionId: 's1', sourceGeneration: 1, seekGeneration: 1, state, loadProgress: bytes, bufferAheadSeconds: 3, seekTarget: null, position, speed: 1 }, at(t));
  };
  for (let t = 0; t <= 31; t += 0.25) hear(t, 'playing');
  for (const start of [31.25, 33.5, 35.75, 38, 40.25]) {
    hear(start, 'buffering', 10);
    for (let t = start + 0.25; t < start + 1.5; t += 0.25) hear(t, 'buffering');
    for (let t = start + 1.5; t < start + 2.25; t += 0.25) hear(t, 'playing');
  }
  for (let t = 42.5; t < 66; t += 0.25) hear(t, 'playing');
  hear(66, 'buffering', 30);
  for (let t = 66.25; t <= 72; t += 0.25) hear(t, 'buffering');
  for (let t = 72.25; t <= 73; t += 0.25) hear(t, 'playing');
  expect(deliveryEvidence(watch).stalls).toBe(0);
  expect(stepDown(watch, plan(), at(73))).toBeNull();
  // A backward step is a seek too; the position held still through a wait is not.
  expect(heardDelivery(watch, { sessionId: 's1', sourceGeneration: 1, seekGeneration: 1, state: 'buffering', position: position - 10, speed: 1 }, at(73.25)).marks).toHaveLength(1);
  // A starved stream whose position moves only while it plays still steps down.
  watch = deliveryWatch(); position = 0; bytes = 0; last = 0;
  for (let t = 0; t <= 45; t += 0.25) hear(t, starved(t));
  expect(stepDown(watch, plan(), at(45))).toMatchObject({ pathId: 'quality-1080p20000k' });
});

test('a pending server handoff defers adaptive and fixed steps until the grace expires', () => {
  const pending = { serverHandoff: 'pending' } as const;
  const watch = feed(deliveryWatch(), 0, 47, starved, 18_000_000);
  const adaptive = { ...appleDirect(), ...pending };
  const fixed = plan(pending);
  const capped = plan({ ...pending, paths: [fixed.paths[0]!] });
  const options = { serverHandoff: true };
  const boundary = 2000 + SERVER_HANDOFF_GRACE_MS; // First buffering mark at 2 s.
  for (const candidate of [adaptive, fixed, capped]) {
    expect(stepDown(watch, candidate, boundary - 1, options)).toBeNull();
  }
  expect(stepDown(watch, adaptive, boundary, options)).toMatchObject({ pathId: 'adaptive-hls' });
  expect(stepDown(watch, fixed, boundary, options)).toMatchObject({ pathId: 'quality-1080p20000k' });
  expect(stepDown(watch, capped, boundary, options)).toBeNull();
  expect(stepDown(watch, adaptive, boundary, { ...options, viewerChose: true })).toBeNull();
});

test('grace starts with buffering even when the original has already played for a long time', () => {
  const smooth = feed(deliveryWatch(), 0, 120, () => 'playing', 18_000_000);
  const watch = feed(smooth, 120_250, 28, starved, 18_000_000);
  expect(stepDown(watch, plan(), 148_250)).toMatchObject({ pathId: 'quality-1080p20000k' });
  expect(stepDown(watch, plan({ serverHandoff: 'pending' }), 148_250, { serverHandoff: true })).toBeNull();
});

test('a new stretch of buffering gets a fresh grace period after playback recovers', () => {
  const watch = feed(deliveryWatch(), 0, 54, t => {
    if ((t >= 2 && t < 9) || (t >= 41 && t < 48) || t >= 51) return 'buffering';
    return 'playing';
  }, 18_000_000);
  expect(stepDown(watch, plan(), 54_000)).toMatchObject({ pathId: 'quality-1080p20000k' });
  expect(stepDown(watch, plan({ serverHandoff: 'pending' }), 54_000, { serverHandoff: true })).toBeNull();
});

test('the grace does not restart when a sustained stretch outlasts the evidence window', () => {
  const watch = feed(deliveryWatch(), 0, 65, t => t % 20 >= 2 && t % 20 < 10 ? 'buffering' : 'playing', 18_000_000);
  const pending = plan({ serverHandoff: 'pending' });
  expect(stepDown(watch, pending, 65_000, { serverHandoff: true })).toMatchObject({ pathId: 'quality-1080p20000k' });
});

test('failure or absent capability allows the normal step while completion starts fresh evidence', () => {
  const watch = feed(deliveryWatch(), 0, 32, starved, 18_000_000);
  const pending = { ...appleDirect(), serverHandoff: 'pending' } as const;
  const step = { pathId: 'adaptive-hls', adaptive: true, throughputBps: 18_000_000 } as const;
  expect(stepDown(watch, pending, 32_000)).toEqual(step);
  expect(stepDown(watch, { ...pending, serverHandoff: 'failed' }, 32_000, { serverHandoff: true })).toEqual(step);

  const completed = { ...pending, serverHandoff: 'completed', selectedPathId: 'adaptive-hls', sourceGeneration: 2, seekGeneration: 2 } as const;
  expect(stepDown(watch, completed, 32_000, { serverHandoff: true })).toBeNull();
  const fresh = heardDelivery(watch, { sessionId: 's1', sourceGeneration: 2, seekGeneration: 2, state: 'playing' }, 32_250);
  expect(deliveryEvidence(fresh)).toEqual({ stalls: 0, stalledShare: 0, throughputBps: null });
  expect(stepDown(fresh, completed, 32_250, { serverHandoff: true })).toBeNull();
});
