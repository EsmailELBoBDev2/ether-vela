import { expect, test } from 'bun:test';
import type { GuideChannel } from '@vela/core';
import { DIALLED_TUNE_DELAY_MS, PENDING_TUNE_MS, RAPID_STEP_MS, Zap, type ZapClock } from '../src/widgets/guide/zap';
import { liveWatchKey } from '../src/widgets/guide/watch-keys';
import type { LiveController } from '../src/widgets/guide/controller';

/** A manual clock: timers fire only when the test advances it. */
function fakeClock() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: ZapClock = {
    now: () => now,
    setTimer: (run, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, run });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimer: timer => { timers.delete(timer as unknown as number); },
  };
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].run();
    }
    now = until;
  };
  return { clock, advance, now: () => now };
}

const ids = ['one', 'two', 'three', 'four'];
const channels = () => ids.map(id => ({ id })) as unknown as GuideChannel[];

function watchZap() {
  const { clock, advance } = fakeClock();
  const tuned: string[] = [];
  const zap = new Zap(0, channels, id => tuned.push(id), () => {}, true, clock);
  return { zap, tuned, advance };
}

test('a single press while watching tunes at once, with nothing dialled', () => {
  const { zap, tuned, advance } = watchZap();
  zap.step(1, 'one');
  expect(tuned).toEqual(['two']);
  expect(zap.target).toBe('');
  advance(10_000);
  expect(tuned).toEqual(['two']);
});

test('two quick presses dial the second step and tune it after the short pause', () => {
  const { zap, tuned, advance } = watchZap();
  zap.step(1, 'one');
  advance(RAPID_STEP_MS - 100);
  zap.step(1, 'one');
  // Dialled from the channel just tuned, not the one still playing.
  expect(zap.target).toBe('three');
  expect(tuned).toEqual(['two']);
  advance(DIALLED_TUNE_DELAY_MS - 1);
  expect(tuned).toEqual(['two']);
  advance(1);
  expect(tuned).toEqual(['two', 'three']);
  expect(zap.target).toBe('');
});

test('a held key dials through channels and tunes only the last one', () => {
  const { zap, tuned, advance } = watchZap();
  zap.step(1, 'one');
  for (let i = 0; i < 4; i++) {
    advance(100);
    zap.step(1, 'one');
  }
  expect(zap.target).toBe('two');
  advance(DIALLED_TUNE_DELAY_MS);
  // The first step tuned at once; the held repeats passed three, four and one
  // without a session each, landing back on the tune already under way.
  expect(tuned).toEqual(['two']);
});

test('a step after an immediate tune counts from the tuned channel before it is reported', () => {
  const { zap, tuned, advance } = watchZap();
  zap.step(1, 'one');
  advance(RAPID_STEP_MS + 100);
  // The player still reports the old channel; the step counts from 'two'.
  zap.step(1, 'one');
  expect(tuned).toEqual(['two', 'three']);
  // Once reported, steps count from the reported channel as usual.
  advance(RAPID_STEP_MS + 100);
  zap.step(1, 'three');
  expect(tuned).toEqual(['two', 'three', 'four']);
});

test('stepping back onto the playing channel is not swallowed while a tune is under way', () => {
  const single = watchZap();
  single.zap.step(1, 'one');
  single.advance(RAPID_STEP_MS + 100);
  single.zap.step(-1, 'one');
  expect(single.tuned).toEqual(['two', 'one']);

  const dialled = watchZap();
  dialled.zap.step(1, 'one');
  dialled.advance(100);
  dialled.zap.step(1, 'one');
  dialled.advance(100);
  dialled.zap.step(-1, 'one');
  dialled.advance(100);
  dialled.zap.step(-1, 'one');
  expect(dialled.zap.target).toBe('one');
  dialled.advance(DIALLED_TUNE_DELAY_MS);
  expect(dialled.tuned).toEqual(['two', 'one']);
});

test('after the pending bound a failed tune rebases steps onto the channel really playing', () => {
  const { zap, tuned, advance } = watchZap();
  zap.step(1, 'one');
  // The tune to 'two' never arrives: the player keeps reporting 'one'.
  advance(PENDING_TUNE_MS + 1);
  zap.step(1, 'one');
  expect(tuned).toEqual(['two', 'two']);
});

test('Enter commits a dialled channel at once and Escape cancels it', () => {
  const { zap, tuned, advance } = watchZap();
  zap.step(1, 'one');
  advance(100);
  zap.step(1, 'one');
  expect(zap.target).toBe('three');
  zap.commit();
  expect(tuned).toEqual(['two', 'three']);
  expect(zap.target).toBe('');

  const cancelled = watchZap();
  cancelled.zap.step(1, 'one');
  cancelled.advance(100);
  cancelled.zap.step(1, 'one');
  expect(cancelled.zap.target).toBe('three');
  cancelled.zap.cancel();
  expect(cancelled.zap.target).toBe('');
  cancelled.advance(10_000);
  expect(cancelled.tuned).toEqual(['two']);
});

test('home flicking still dials and waits, and stepping back to its origin tunes nothing', () => {
  const { clock, advance } = fakeClock();
  const tuned: string[] = [];
  const home = new Zap(800, channels, id => tuned.push(id), () => {}, false, clock);
  home.step(1, 'one');
  expect(home.target).toBe('two');
  expect(tuned).toEqual([]);
  advance(799);
  expect(tuned).toEqual([]);
  home.step(-1, 'one');
  expect(home.target).toBe('one');
  advance(800);
  expect(tuned).toEqual([]);
});

test('the keyboard live key commits and cancels a dialled channel, and only then', () => {
  const calls: string[] = [];
  const controller = {
    zapWatch: () => calls.push('zap'),
    commitWatchZap: () => calls.push('commit'),
    cancelWatchZap: () => calls.push('cancel'),
  } as unknown as LiveController;
  expect(liveWatchKey(controller, 'Enter', 'one', true)).toBe(true);
  expect(liveWatchKey(controller, 'Escape', 'one', true)).toBe(true);
  expect(liveWatchKey(controller, 'Enter', 'one', false)).toBe(false);
  expect(liveWatchKey(controller, 'Escape', 'one', false)).toBe(false);
  expect(calls).toEqual(['commit', 'cancel']);
});
