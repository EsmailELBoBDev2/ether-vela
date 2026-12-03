import { expect, test } from 'bun:test';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';
import { dismissUpNext, playbackActivity, tickUpNext, UP_NEXT_INITIAL, upNextEnded, upNextStart, viewerPaused } from '../src/widgets/player/up-next-model';

const frame = { now: 100, available: true, inCredits: true, playing: true, ended: false, streak: 0, promptAfter: 3 };

test('tail credits win over the first credits break and fallback starts 25 seconds from the end', () => {
  const markers: PlaybackPlan['markers'] = [
    { kind: 'intro', startSeconds: 4, endSeconds: 12 },
    { kind: 'credits', startSeconds: 120, endSeconds: 140 },
    { kind: 'credits', startSeconds: 160, endSeconds: 180, final: true },
  ];
  expect(upNextStart(markers, 180)).toBe(160);
  expect(upNextStart(markers.slice(0, 2), 180)).toBe(120);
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

test('a session the server ends under a paused viewer is no end to advance from', () => {
  const end = { server: false, player: false, paused: false, position: 60, duration: 180 };
  expect(upNextEnded({ ...end, server: true })).toBe(true);
  expect(upNextEnded({ ...end, server: true, paused: true })).toBe(false);
  expect(upNextEnded({ ...end, player: true, position: 179 })).toBe(true);
  // A multipart source can end before the plan's full episode timeline does.
  expect(upNextEnded({ ...end, player: true, position: 90 })).toBe(false);
  expect(upNextEnded({ ...end, player: true, duration: 0 })).toBe(true);
  expect(upNextEnded(end)).toBe(false);
});

test('the pause before a server end outlasts the engine reporting its own end', () => {
  const at = (states: Snapshot['state'][]) => states.reduce(viewerPaused, false);
  const ended = (states: Snapshot['state'][]) => upNextEnded({ server: true, player: true, paused: at(states), position: 60, duration: 180 });
  expect(ended(['playing', 'paused', 'ended'])).toBe(false);
  expect(ended(['playing', 'paused', 'buffering', 'ended'])).toBe(false);
  expect(ended(['paused', 'playing', 'ended'])).toBe(true);
  // The player's own end of file still advances.
  expect(upNextEnded({ server: false, player: true, paused: at(['playing', 'ended']), position: 179, duration: 180 })).toBe(true);
});
