import { expect, test } from 'bun:test';
import type { PlaybackPlan } from '../src/wire';
import { openingHint, openingQuality, transcodeOpeningBudget, mayAbandonOpeningLoad, AdaptiveWarmGate, adaptiveRungs, canCommitFirstTarget, encoderCanUpgrade, encoderPace, encoderPacedResponse, firstUpgradeBudget, openingTranscodeBufferMs, openingTranscodeQueueFull, queuedRepairRetainMs, shouldRetreatFromEncoderUpgrade, rungSwitchBufferMs, rungCanKeepUp, transcodeCanGrow } from '../src/adaptive-vod';

test('the first budget applies headroom to the peak segment body rate', () => {
  expect(firstUpgradeBudget(0)).toBe(0);
  expect(firstUpgradeBudget(10e6)).toBe(6.5e6);
});

test('copy can switch freely, old transcodes reserve six seconds, and known-fast transcodes reserve a startup and segment', () => {
  expect(rungSwitchBufferMs(false, undefined, 4000)).toBe(0);
  expect(rungSwitchBufferMs(false, 0.8, 4000)).toBe(0);
  expect(rungSwitchBufferMs(true, undefined, 4000)).toBe(6000);
  expect(rungSwitchBufferMs(true, undefined, 4000, 1080)).toBe(6000);
  expect(rungSwitchBufferMs(true, undefined, 4000, 2160)).toBe(10000);
  expect(rungSwitchBufferMs(true, undefined, 0, 2160)).toBe(10000);
  expect(rungSwitchBufferMs(true, 1.2, 4000, 2160)).toBe(7000);
  expect(rungSwitchBufferMs(true, 1.19, 4000)).toBe(Infinity);
  expect(rungSwitchBufferMs(true, 1.2, 4000)).toBe(7000);
  expect(rungSwitchBufferMs(true, 2, 500)).toBe(3500);
});

test('encoder startup retreats on two slow segments or a buffer below the safety floor', () => {
  expect(shouldRetreatFromEncoderUpgrade(1, 4000, 4883, 6000, false)).toBe(false);
  expect(shouldRetreatFromEncoderUpgrade(1, 4000, 1000, 3499, false)).toBe(true);
  expect(shouldRetreatFromEncoderUpgrade(2, 4000, 4001, 6000, false)).toBe(false);
  expect(shouldRetreatFromEncoderUpgrade(2, 4000, 4001, 6000, true)).toBe(true);
  expect(shouldRetreatFromEncoderUpgrade(2, 4000, 4000, 6000, true)).toBe(false);
  expect(shouldRetreatFromEncoderUpgrade(2, 0, 4000, 6000, true)).toBe(false);
});

test('ladder facts preserve zero-based master indices and preserve unknown encode speeds', () => {
  const facts = adaptiveRungs([
    { height: 360, bandwidth: 700e3, copy: false },
    { height: -1 },
    { height: 720, bandwidth: 4e6, copy: false, speed: 1.1 },
    { height: 1080, bandwidth: 8e6, copy: true, speed: 0.1 },
    { height: 2160, bandwidth: 16e6, copy: false, speed: 1.2 },
  ]);
  expect(facts.map(fact => fact.variant)).toEqual([0, 2, 3, 4]);
  expect(facts.map(fact => rungCanKeepUp(fact.speed, fact.copy))).toEqual([true, false, true, true]);
  expect(facts[2]?.speed).toBeUndefined();
  expect(adaptiveRungs(undefined)).toEqual([]);
});

test('legacy transcodes use measured header wait with a margin for larger rungs', () => {
  expect(encoderPace(500, 125)).toBeUndefined();
  expect(encoderPace(4000, 20)).toBeUndefined();
  expect(encoderPace(4000, undefined)).toBeUndefined();
  const measured = encoderPace(4000, 1600);
  expect(measured).toBe(2.5);
  expect(encoderCanUpgrade(undefined, measured, 240, 720)).toBe(true);
  expect(encoderCanUpgrade(undefined, measured, 240, 1080)).toBe(false);
  expect(encoderCanUpgrade(2, 1, 240, 1080)).toBe(true);
  expect(encoderCanUpgrade(1.1, 5, 240, 1080)).toBe(false);
});

test('legacy UHD needs encoder pace measured at HD resolution', () => {
  const fastSd = encoderPace(4000, 902.9);
  expect(encoderCanUpgrade(undefined, fastSd, 240, 1080)).toBe(true);
  expect(encoderCanUpgrade(undefined, fastSd, 240, 2160)).toBe(false);
  expect(encoderCanUpgrade(undefined, undefined, 1080, 2160)).toBe(false);
  expect(encoderCanUpgrade(undefined, 2, 1080, 2160)).toBe(false);
  expect(encoderCanUpgrade(undefined, 2.5, 1080, 2160)).toBe(true);
  expect(encoderCanUpgrade(1.3, undefined, 240, 2160)).toBe(true);
});

test('opening transcodes bound the queue and confirm partial jumps', () => {
  expect(openingTranscodeBufferMs(4000)).toBe(10_000);
  expect(openingTranscodeBufferMs(0)).toBe(10_000);
  expect(openingTranscodeQueueFull(6100, 4000, 1)).toBe(false);
  expect(openingTranscodeQueueFull(6600, 4000, 1)).toBe(true);
  expect(openingTranscodeQueueFull(15_997, 4000, 1)).toBe(true);
  expect(canCommitFirstTarget(true, 720, 1080, 1)).toBe(false);
  expect(canCommitFirstTarget(true, 1080, 1080, 1)).toBe(true);
  expect(canCommitFirstTarget(true, 720, 1080, 2)).toBe(true);
  expect(transcodeCanGrow(0, true, 4000, 1700)).toBe(true);
  expect(transcodeCanGrow(0, true, 4000, 4100)).toBe(false);
  expect(transcodeCanGrow(0, false, 4000, 1700)).toBe(false);
});

test('queue repair only rewrites copy playback', () => {
  expect(queuedRepairRetainMs(true, true)).toBeUndefined();
  expect(queuedRepairRetainMs(true, false)).toBeUndefined();
  expect(queuedRepairRetainMs(false, true)).toBe(1000);
  expect(queuedRepairRetainMs(false, false)).toBe(6000);
});

test('paced markers prefer the explicit header and recognize legacy chunked keepalives', () => {
  expect(encoderPacedResponse('1', 'bytes', '177486')).toBe(true);
  expect(encoderPacedResponse(null, 'none', null)).toBe(true);
  expect(encoderPacedResponse(null, 'none', '177486')).toBe(false);
  expect(encoderPacedResponse(null, 'bytes', null)).toBe(false);
});

test('a refused warm uses the legacy reserve immediately and stays attempted when the target changes', () => {
  const warm = new AdaptiveWarmGate();
  const hint = warm.hint(2, 1.5, 1000)!;
  warm.resolve(2, hint.attempt, false);
  expect(warm.switchBufferMs(2, 1.5, 4000, 1080, 1001)).toBe(6000);
  expect(warm.hint(3, 1.5, 2000)).toBeDefined();
  expect(warm.hint(2, 1.5, 4000)).toBeUndefined();
});

test('an unanswered or timed out warm leaves the legacy switch available and ignores late admission', () => {
  const warm = new AdaptiveWarmGate();
  const hint = warm.hint(2, 1.5, 1000)!;
  const legacy = rungSwitchBufferMs(true, undefined, 4000, 2160);
  expect(warm.switchBufferMs(2, 1.5, 4000, 2160, 1001)).toBe(legacy);
  expect(warm.switchBufferMs(2, 1.5, 4000, 2160, 8000)).toBe(legacy);
  expect(warm.hint(2, 1.5, 8000)).toBeUndefined();
  warm.resolve(2, hint.attempt, true);
  expect(warm.switchBufferMs(2, 1.5, 4000, 2160, 8001)).toBe(legacy);
});

test('a live warm admission may shorten the legacy reserve but never extend it', () => {
  const warm = new AdaptiveWarmGate();
  const hint = warm.hint(2, 1.5, 1000)!;
  warm.resolve(2, hint.attempt, true);
  expect(warm.switchBufferMs(2, 1.5, 4000, 2160, 1001)).toBe(7000);
  expect(warm.switchBufferMs(2, 1.5, 4000, 1080, 1001)).toBe(6000);
});

test('the target init waits for warm admission or refusal, bounded by the cap and playable reserve', () => {
  const warm = new AdaptiveWarmGate();
  expect(warm.waitForInitMs(2, 1000, 8000, 6000)).toBe(0);
  const accepted = warm.hint(2, 1.5, 1000)!;
  expect(warm.waitForInitMs(2, 1000, 8000, 6000)).toBe(300);
  expect(warm.waitForInitMs(2, 1100, 6050, 6000)).toBe(50);
  expect(warm.waitForInitMs(2, 1100, 6000, 6000)).toBe(0);
  warm.resolve(2, accepted.attempt, true);
  expect(warm.waitForInitMs(2, 1100, 8000, 6000)).toBe(0);
  const refused = warm.hint(3, 1.5, 1200)!;
  warm.resolve(3, refused.attempt, false);
  expect(warm.waitForInitMs(3, 1204, 8000, 6000)).toBe(0);
  const pending = warm.hint(4, 1.5, 1300)!;
  expect(warm.waitForInitMs(4, 1599, 8000, 6000)).toBe(1);
  expect(warm.waitForInitMs(4, 1600, 8000, 6000)).toBe(0);
  warm.resolve(4, pending.attempt, true);
  expect(warm.waitForInitMs(4, 1650, 8000, 6000)).toBe(0);
});

test('a transcode opens within the network, device, viewer and encoder ceilings', () => {
  const plan = {
    selectedPathId: 'auto', paths: [{ id: 'auto', kind: 'transcode', transport: 'hls', adaptive: true }],
    ladder: [
      { height: 2160, bandwidth: 29e6, copy: false, speed: 0.9 },
      { height: 1080, bandwidth: 7_660_000, copy: false, speed: 1.6 },
      { height: 720, bandwidth: 3_187_000, copy: false, speed: 2 },
      { height: 360, bandwidth: 1e6, copy: false, speed: 3 },
    ],
  } as PlaybackPlan;
  expect(transcodeOpeningBudget(plan, false)).toBe(7_660_000);
  expect(transcodeOpeningBudget(plan, true)).toBe(3_187_000);
  expect(transcodeOpeningBudget(plan, false, 6e6)).toBe(3_187_000);
  expect(transcodeOpeningBudget(plan, false, 100e6, 720)).toBe(3_187_000);
  expect(transcodeOpeningBudget(plan, true, 100e6, 2160, 1.5e6)).toBe(1e6);
  expect(transcodeOpeningBudget(plan, false, 100e6)).toBe(7_660_000);
  expect(transcodeOpeningBudget({ ...plan, selectedPathId: 'fixed' }, false)).toBe(0);
  expect(mayAbandonOpeningLoad(true, false, true)).toBe(false);
  expect(mayAbandonOpeningLoad(false, false, true)).toBe(true);
});

test('Ether opening hint sends the active viewport, network class and a once-discounted rate in kbps', () => {
  const screen = { width: 1920, height: 1080 };
  const client = { hls: true, maxWidth: 1280, maxHeight: 720 } as import('../src/wire').ClientCapabilities;
  for (const bps of [undefined, 0, -1, Infinity, NaN]) {
    expect(openingHint(client, screen, false, bps)).toBeUndefined();
    expect(openingHint(client, screen, true, bps)).toBeUndefined();
  }
  expect(openingHint({ ...client, maxBitrate: 4e6 }, screen, true, 20e6)).toEqual({
    viewport: { width: 1280, height: 720 }, estimateSource: 'history', networkClass: 'metered', sustainableBitrateKbps: 13000,
  });
  expect(openingHint(client, screen, false, 20e6)).toMatchObject({ sustainableBitrateKbps: 13000, estimateSource: 'history' });
  expect(openingHint({ ...client, maxBitrate: 4e6 }, screen, false, 20e6)?.sustainableBitrateKbps).toBe(13000);
  expect(openingHint(client, undefined, true, 20e6)).toBeUndefined();
  expect(openingHint({ ...client, hls: false }, screen, true, 20e6)).toBeUndefined();
});

test('only admit an exact eligible master offer and require history for a verified copy peak', () => {
  const hint = { viewport: { width: 1920, height: 1080 }, estimateSource: 'history', networkClass: 'unmetered',
    sustainableBitrateKbps: 9000 } as const;
  const q = { id: 'base', videoCodec: 'hvc1', url: 'base/index.m3u8', height: 1080, width: 1920, bitrate: 7_660_000 };
  const plan = { selectedPathId: 'p', paths: [{ id: 'p', kind: 'remux', transport: 'hls', adaptive: true, qualities: [q] }],
    ladder: [{ height: 1080, bandwidth: q.bitrate, copy: true }],
    openingVariant: { id: 'base', height: 1080, bitrateKbps: 7660, mode: 'copy', reason: 'Localized text' },
  } as PlaybackPlan;
  expect(openingQuality(plan, hint)).toBe(q);
  expect(openingQuality(plan, { ...hint, estimateSource: 'seed' })).toBeUndefined();
  expect(openingQuality(plan, { ...hint, sustainableBitrateKbps: 7659 })).toBeUndefined();
  expect(openingQuality(plan, { ...hint, viewport: { width: 1280, height: 720 } })).toBeUndefined();
  expect(openingQuality({ ...plan, ladder: [] }, hint)).toBeUndefined();
  expect(openingQuality({ ...plan, openingVariant: { ...plan.openingVariant!, id: 'stale' } }, hint)).toBeUndefined();
  expect(openingQuality({ ...plan, openingVariant: undefined }, hint)).toBeUndefined();
});

test('an Ether-selected copy can exceed the route hint only within the declared codecs and cap', () => {
  const client = { mse: true, videoCodecs: ['hevc'], audioCodecs: ['aac'] } as import('../src/wire').ClientCapabilities;
  const hint = openingHint(client, { width: 3840, height: 2160 }, false, 16e6)!;
  expect(hint.sustainableBitrateKbps).toBe(10400);
  const copy = { id: 'copy', url: '/copy', height: 2160, width: 3840, bitrate: 48_200_000, videoCodec: 'hvc1.1', audioCodec: 'mp4a.40.2' };
  const low = { ...copy, id: 'low', url: '/low', height: 720, width: 1280, bitrate: 7_400_000 };
  const plan = { selectedPathId: 'master', paths: [
    { id: 'primary', kind: 'direct', transport: 'file', original: true },
    { id: 'master', kind: 'transcode', transport: 'hls', adaptive: true, qualities: [copy, low] },
  ], ladder: [copy, low].map(q => ({ height: q.height, bandwidth: q.bitrate, copy: q === copy })),
  openingVariant: { id: 'copy', height: 2160, bitrateKbps: 48200, mode: 'copy', reason: '' } } as PlaybackPlan;
  expect(openingQuality(plan, hint, client)).toBe(copy);
  expect(openingQuality(plan, hint, { ...client, maxBitrate: 10e6 })).toBeUndefined();
  expect(openingQuality(plan, hint, { ...client, videoCodecs: ['h264'] })).toBeUndefined();
  expect(openingQuality(plan, hint, { ...client, audioCodecs: [] })).toBeUndefined();
  expect(openingQuality({ ...plan, openingVariant: { id: 'low', height: 720, bitrateKbps: 7400, mode: 'transcode', reason: '' } }, hint, client)).toBe(low);
  expect(transcodeOpeningBudget({ ...plan, selectedPathId: 'primary' }, false)).toBe(0);
});
