import { expect, test } from 'bun:test';
import type { PlaybackPlan } from '@vela/player-api';
import { dismissUpNext, playbackActivity, tickUpNext, UP_NEXT_INITIAL, upNextStart } from '../src/widgets/player/up-next-model';

const frame = { now: 100, available: true, inCredits: true, playing: true, ended: false, streak: 0, promptAfter: 3 };

test('tail credits win over the first credits break and fallback starts 25 seconds from the end', () => {
  const markers: PlaybackPlan['markers'] = [
    { kind: 'intro', startSeconds: 4, endSeconds: 12 },
    { kind: 'credits', startSeconds: 120, endSeconds: 140 },
    { kind: 'credits', startSeconds: 160, endSeconds: 180, final: true },
  ];
  expect(upNextStart(markers, 180)).toBe(160);
  expect(upNextStart(markers.slice(0, 2), 180)).toBeNull();
  expect(upNextStart(markers.slice(0, 1), 180)).toBe(155);
  expect(upNextStart(undefined, 20)).toBe(10);
  expect(upNextStart(undefined, 0)).toBeNull();
});

test('waits for presenting playback in the credits and counts 10 seconds', () => {
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, available: false })).toBe(UP_NEXT_INITIAL);
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, inCredits: false })).toBe(UP_NEXT_INITIAL);
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, playing: false })).toBe(UP_NEXT_INITIAL);
  const running = tickUpNext(UP_NEXT_INITIAL, frame);
  expect(running).toEqual({ phase: 'counting', clock: { startedAt: 100, remainingMs: 10_000 } });
  expect(tickUpNext(running, { ...frame, now: 10_099 })).toBe(running);
  expect(tickUpNext(running, { ...frame, now: 10_100 }).phase).toBe('advance');
});

test('a busy timeline or pause holds the clock and a backward seek re-arms it', () => {
  const running = tickUpNext(UP_NEXT_INITIAL, frame);
  const held = tickUpNext(running, { ...frame, now: 3_100, available: false });
  expect(held.clock).toEqual({ remainingMs: 7000, startedAt: null });
  expect(tickUpNext(held, { ...frame, now: 20_000, playing: false })).toBe(held);
  const resumed = tickUpNext(held, { ...frame, now: 20_000 });
  expect(tickUpNext(resumed, { ...frame, now: 26_999 })).toBe(resumed);
  expect(tickUpNext(resumed, { ...frame, now: 27_000 }).phase).toBe('advance');
  expect(tickUpNext(resumed, { ...frame, now: 21_000, inCredits: false })).toBe(UP_NEXT_INITIAL);
});

test('end wins over an active countdown while Keep watching survives end', () => {
  const running = tickUpNext(UP_NEXT_INITIAL, frame);
  expect(tickUpNext(running, { ...frame, now: 200, ended: true, playing: false }).phase).toBe('advance');
  const dismissed = dismissUpNext(running);
  expect(tickUpNext(dismissed, { ...frame, now: 12_000, ended: true })).toBe(dismissed);
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, inCredits: false, ended: true }).phase).toBe('advance');
});

test('three consecutive autoplays require confirmation unless the viewer intervenes or turns it off', () => {
  let streak = 0;
  for (let i = 0; i < 3; i++) {
    expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, streak, ended: true }).phase).toBe('advance');
    streak = playbackActivity(streak, 'autoplay');
  }
  const confirm = tickUpNext(UP_NEXT_INITIAL, { ...frame, streak, ended: true });
  expect(confirm.phase).toBe('confirm');
  streak = playbackActivity(streak, 'input');
  expect(tickUpNext(confirm, { ...frame, streak, ended: true })).toBe(confirm);
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, streak, ended: true }).phase).toBe('advance');
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, streak: 12, ended: true, promptAfter: 0 }).phase).toBe('advance');
});

test('credits with a scene after them leave Up Next to the end of the episode', () => {
  const credits: PlaybackPlan['markers'] = [{ kind: 'credits', startSeconds: 120, endSeconds: 140 }];
  expect(upNextStart(credits, 180)).toBeNull();
  expect(upNextStart([{ kind: 'intro', startSeconds: 4, endSeconds: 12 }, ...credits], 180)).toBeNull();
  // Unflagged credits are the tail credits only when they reach the known end.
  expect(upNextStart([{ kind: 'credits', startSeconds: 150, endSeconds: 180 }], 180)).toBe(150);
  expect(upNextStart([{ kind: 'credits', startSeconds: 120, endSeconds: 179 }], 180)).toBeNull();
  expect(upNextStart([{ kind: 'credits', startSeconds: 120, endSeconds: 179, final: true }], 180)).toBe(120);
  // With the duration unknown only flagged tail credits count.
  for (const unknown of [0, Number.NaN]) {
    expect(upNextStart(credits, unknown)).toBeNull();
    expect(upNextStart([{ ...credits[0]!, final: true }], unknown)).toBe(120);
  }
});
