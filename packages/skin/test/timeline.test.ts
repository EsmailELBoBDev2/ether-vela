import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { playbackTimeline, scrubStep } from '../src/widgets/player/timeline';

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

function playback() {
  const timeline = playbackTimeline();
  const seeks: number[] = [];
  const abandon = jest.fn();
  const preview = (seconds: number, explicit = false, windowStart = 0) =>
    timeline.preview(seconds, windowStart, offset => { seeks.push(windowStart + offset); }, abandon, explicit);
  return { timeline, seeks, abandon, preview };
}

test('ordinary button steps coalesce into one seek after 650 ms', () => {
  const { timeline, seeks, preview } = playback();
  preview(55);
  jest.advanceTimersByTime(600);
  preview(60);
  jest.advanceTimersByTime(649);
  expect(seeks).toEqual([]);
  expect(timeline.offset()).toBe(60);
  jest.advanceTimersByTime(1);
  expect(seeks).toEqual([60]);
  expect(timeline.offset()).toBeUndefined();
});

test('grabbing replaces the settle timer and waits for Select through subsequent moves', () => {
  const { timeline, seeks, preview } = playback();
  preview(55);
  preview(60, true);
  expect(timeline.isScrubbing()).toBe(true);
  preview(scrubStep(timeline.offset()!, -15, 100), timeline.isScrubbing());
  jest.advanceTimersByTime(2000);
  expect(seeks).toEqual([]);
  expect(timeline.offset()).toBe(45);
  timeline.consume();
  timeline.consume();
  expect(seeks).toEqual([45]);
  expect(timeline.isScrubbing()).toBe(false);
});

test('blur cancels a grabbed preview and settles an ordinary step', () => {
  const { timeline, seeks, preview, abandon } = playback();
  preview(0, true);
  expect(timeline.offset()).toBe(0);
  timeline.finishHold();
  expect(abandon).toHaveBeenCalledTimes(1);
  expect(seeks).toEqual([]);
  preview(12);
  timeline.finishHold();
  jest.advanceTimersByTime(1000);
  expect(seeks).toEqual([12]);
});

test('discarding on a source change clears both preview modes', () => {
  const { timeline, seeks, preview, abandon } = playback();
  for (const explicit of [false, true]) {
    preview(5, explicit);
    timeline.discard();
    jest.advanceTimersByTime(1000);
    expect(timeline.offset()).toBeUndefined();
  }
  expect(abandon).toHaveBeenCalledTimes(2);
  expect(seeks).toEqual([]);
});

test('preview clamps in either direction and commits in the captured live window', () => {
  const { timeline, seeks, preview } = playback();
  expect(scrubStep(4, -15, 100)).toBe(0);
  const end = scrubStep(96, 5, 100);
  expect(end).toBe(100);
  preview(end, true, 3600);
  expect(timeline.offset()).toBe(100);
  timeline.consume();
  expect(seeks).toEqual([3700]);
});
