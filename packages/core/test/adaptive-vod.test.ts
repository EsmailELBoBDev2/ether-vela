import { expect, test } from 'bun:test';
import { adaptiveRungs, canCommitFirstTarget, encoderCanUpgrade, encoderPace, encoderPacedResponse, firstUpgradeBudget, openingTranscodeBufferMs, openingTranscodeQueueFull, queuedRepairRetainMs, shouldRetreatFromEncoderUpgrade, rungSwitchBufferMs, rungCanKeepUp, transcodeCanGrow } from '../src/adaptive-vod';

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
  expect(openingTranscodeBufferMs(4000, false)).toBe(10_000);
  expect(openingTranscodeBufferMs(0, false)).toBe(10_000);
  expect(openingTranscodeBufferMs(4000, true)).toBe(11_000);
  expect(openingTranscodeQueueFull(6100, 4000, false, 1)).toBe(false);
  expect(openingTranscodeQueueFull(6600, 4000, false, 1)).toBe(true);
  expect(openingTranscodeQueueFull(15_997, 4000, false, 1)).toBe(true);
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
