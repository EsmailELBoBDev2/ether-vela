import { describe, expect, test } from 'bun:test';
import { defaultPlaybackChoices } from '@vela/core';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';
import { playbackSkip } from '../src/widgets/player/skip-model';
import { dismissUpNext, END_WATCH_INITIAL, endReturnTitle, playbackActivity, readUpNext, READING_INITIAL, tickUpNext, UP_NEXT_INITIAL, upNextDue, upNextEnd, upNextEnded, upNextStart, upNextTimeLeftMs, watchEnd, watchUpNextSeek } from '../src/widgets/player/up-next-model';

const frame = { now: 100, countdownMs: 10_000, available: true, startSource: 'credits' as const, playing: true, ended: false, streak: 0, promptAfter: 3 };

test('tail credits win over the first credits break and fallback starts the countdown before the end', () => {
  const markers: PlaybackPlan['markers'] = [
    { kind: 'intro', startSeconds: 4, endSeconds: 12 },
    { kind: 'credits', startSeconds: 120, endSeconds: 140 },
    { kind: 'credits', startSeconds: 160, endSeconds: 180, final: true },
  ];
  expect(upNextStart(markers, 180, 10)).toEqual({ seconds: 160, source: 'credits' });
  expect(upNextStart(markers.slice(0, 2), 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
  expect(upNextStart(markers.slice(0, 1), 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
  expect(upNextStart(undefined, 20, 10)).toEqual({ seconds: 10, source: 'fallback' });
  expect(upNextStart(undefined, 0, 10)).toBeNull();
});

test('waits for presenting playback in the credits and counts 10 seconds', () => {
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, available: false })).toBe(UP_NEXT_INITIAL);
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, startSource: null })).toBe(UP_NEXT_INITIAL);
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, playing: false })).toBe(UP_NEXT_INITIAL);
  const running = tickUpNext(UP_NEXT_INITIAL, frame);
  expect(running).toEqual({ phase: 'counting', clock: { durationMs: 10_000, startedAt: 100, remainingMs: 10_000 } });
  expect(tickUpNext(running, { ...frame, now: 10_099 })).toBe(running);
  expect(tickUpNext(running, { ...frame, now: 10_100 }).phase).toBe('advance');
});

test('a fallback holds at zero until playback ends, then advances or asks for confirmation', () => {
  const start = upNextStart(undefined, 180, 10)!;
  const fallback = { ...frame, startSource: start.source };
  const running = tickUpNext(UP_NEXT_INITIAL, fallback);
  expect(running).toEqual({ phase: 'counting', clock: { durationMs: 10_000, startedAt: 100, remainingMs: 10_000 } });
  expect(tickUpNext(running, { ...fallback, now: 10_099 })).toBe(running);
  const held = tickUpNext(running, { ...fallback, now: 10_100 });
  expect(held).toEqual({ phase: 'counting', clock: { durationMs: 10_000, startedAt: null, remainingMs: 0 } });

  const tail = { ...fallback, now: 25_100 };
  expect(tickUpNext(held, tail)).toBe(held);
  expect(tickUpNext(held, { ...tail, startSource: null })).toBe(UP_NEXT_INITIAL);

  const ended = { ...tail, playing: false, ended: true };
  expect(tickUpNext(held, { ...ended, available: false })).toBe(held);
  expect(tickUpNext(held, ended).phase).toBe('advance');
  expect(tickUpNext(held, { ...ended, streak: 3 }).phase).toBe('confirm');
  const dismissed = dismissUpNext(held);
  expect(tickUpNext(dismissed, ended)).toBe(dismissed);
});

test('a busy timeline or pause holds the clock and a backward seek re-arms it', () => {
  const running = tickUpNext(UP_NEXT_INITIAL, frame);
  const held = tickUpNext(running, { ...frame, now: 3_100, available: false });
  expect(held.clock).toEqual({ durationMs: 10_000, remainingMs: 7000, startedAt: null });
  expect(tickUpNext(held, { ...frame, now: 20_000, playing: false })).toBe(held);
  const resumed = tickUpNext(held, { ...frame, now: 20_000 });
  expect(tickUpNext(resumed, { ...frame, now: 26_999 })).toBe(resumed);
  expect(tickUpNext(resumed, { ...frame, now: 27_000 }).phase).toBe('advance');
  expect(tickUpNext(resumed, { ...frame, now: 21_000, startSource: null })).toBe(UP_NEXT_INITIAL);
});

test('end wins over an active countdown while Keep watching survives end', () => {
  const running = tickUpNext(UP_NEXT_INITIAL, frame);
  expect(tickUpNext(running, { ...frame, now: 200, ended: true, playing: false }).phase).toBe('advance');
  const dismissed = dismissUpNext(running);
  expect(tickUpNext(dismissed, { ...frame, now: 12_000, ended: true })).toBe(dismissed);
  expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, startSource: null, ended: true }).phase).toBe('advance');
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

describe('a paused session the server ends is no end to advance from; the engine\'s end of file is', () => {
  type Step = { server?: boolean; completed?: boolean; state: Snapshot['state']; position: number; duration?: number; engineDuration?: number; sessionId?: string };
  /** Steps the end watch as the chrome does on each report, and says whether Up Next advances after each step. */
  const run = (steps: Step[]) => {
    let watch = END_WATCH_INITIAL;
    return steps.map(({ server = false, completed = false, state, position, duration = 180, engineDuration, sessionId = 'a' }) => {
      watch = watchEnd(watch, { sessionId, server, state, position, duration, engineDuration });
      return upNextEnded(watch, completed);
    });
  };

  test('the end of a downloaded file counts even when its catalogue runtime is longer', () => {
    const shortEOF: Step = { state: 'ended', position: 32, duration: 5_400, engineDuration: 32 };
    expect(run([{ ...shortEOF, sessionId: 'local-movie' }, { ...shortEOF, sessionId: 'local-movie', state: 'playing' }]))
      .toEqual([true, false]);
    expect(run([shortEOF])).toEqual([false]);
  });

  test('paused near the end, then the server end and the engine\'s ended echo', () => {
    expect(run([
      { state: 'playing', position: 178 },
      { state: 'paused', position: 178.75 },
      { server: true, state: 'paused', position: 178.75 },
      { server: true, state: 'ended', position: 178.75 },
    ])).toEqual([false, false, false, false]);
  });

  test('a pause from outside the player\'s controls (headset, system, picture in picture) counts the same', () => {
    // Only the engine's state is read: no command is involved.
    expect(run([
      { state: 'playing', position: 100 },
      { state: 'paused', position: 100 },
      { state: 'buffering', position: 100 },
      { server: true, state: 'paused', position: 100 },
    ]).at(-1)).toBe(false);
  });

  test('a genuine end while playing advances whichever end comes first', () => {
    expect(run([
      { state: 'playing', position: 179.5 },
      { state: 'ended', position: 180 },
      { server: true, state: 'ended', position: 180 },
    ])).toEqual([false, true, true]);
    expect(run([
      { state: 'playing', position: 179.5 },
      { server: true, completed: true, state: 'playing', position: 179.5 },
      { server: true, completed: true, state: 'ended', position: 180 },
    ])).toEqual([false, true, true]);
  });

  test('an engine that pauses itself at its end of file advances, ended first or paused first, with Info open meanwhile', () => {
    const endedFirst = run([
      { state: 'playing', position: 179.5 },
      { state: 'ended', position: 180 },
      { state: 'paused', position: 180 },
      { server: true, state: 'paused', position: 180 },
    ]);
    const pausedFirst = run([
      { state: 'playing', position: 179.5 },
      { state: 'paused', position: 179.99 },
      { state: 'ended', position: 180 },
      { server: true, state: 'ended', position: 180 },
    ]);
    expect(endedFirst.slice(1)).toEqual([true, true, true]);
    expect(pausedFirst.slice(2)).toEqual([true, true]);
    // Info open defers Up Next while the end arrives; closing it then advances.
    let state = tickUpNext(UP_NEXT_INITIAL, frame);
    state = tickUpNext(state, { ...frame, now: 200, available: false, playing: false, ended: pausedFirst[2]! });
    state = tickUpNext(state, { ...frame, now: 300, available: false, playing: false, ended: pausedFirst[3]! });
    expect(state.phase).toBe('counting');
    expect(tickUpNext(state, { ...frame, now: 400, playing: false, ended: pausedFirst[3]! }).phase).toBe('advance');
  });

  test('a pause in one session does not carry into the next', () => {
    expect(run([
      { state: 'paused', position: 60 },
      { sessionId: 'b', state: 'playing', position: 0 },
      { sessionId: 'b', state: 'ended', position: 180 },
      { sessionId: 'b', server: true, state: 'ended', position: 180 },
    ]).slice(2)).toEqual([true, true]);
    // A new session starts clean even before its first playing report.
    expect(run([{ state: 'paused', position: 60 }, { sessionId: 'b', server: true, state: 'loading', position: 0 }]).at(-1)).toBe(false);
  });

  test('paused mid-episode, then the server end', () => {
    expect(run([
      { state: 'playing', position: 60 },
      { state: 'paused', position: 60 },
      { server: true, state: 'paused', position: 60 },
    ]).at(-1)).toBe(false);
    // Both a server interruption while playing and a multipart source ending early hold the episode.
    expect(run([{ state: 'playing', position: 60 }, { server: true, state: 'playing', position: 60 }]).at(-1)).toBe(false);
    expect(run([{ state: 'playing', position: 89 }, { state: 'ended', position: 90 }]).at(-1)).toBe(false);
  });

  test('paused, played again, then a genuine end', () => {
    expect(run([
      { state: 'paused', position: 100 },
      { state: 'playing', position: 100 },
      { state: 'ended', position: 180 },
      { server: true, state: 'ended', position: 180 },
    ]).slice(2)).toEqual([true, true]);
  });

  test('with the duration unknown the engine\'s end is the end, and a pause still holds a server end', () => {
    expect(run([{ state: 'playing', position: 30, duration: 0 }, { state: 'ended', position: 31, duration: 0 }]).at(-1)).toBe(true);
    expect(run([
      { state: 'paused', position: 30, duration: 0 },
      { server: true, state: 'paused', position: 30, duration: 0 },
      { server: true, state: 'ended', position: 30, duration: 0 },
    ]).at(-1)).toBe(false);
  });

  test('Play on a paused session the server has ended does not advance', () => {
    const pausedThenEnded: Step[] = [
      { state: 'playing', position: 178 },
      { state: 'paused', position: 178.75 },
      { server: true, state: 'paused', position: 178.75 },
    ];
    // The viewer presses Play, or a host resumes as the ended plan is applied: the end stays as the server left it.
    expect(run([...pausedThenEnded, { server: true, state: 'playing', position: 178.75 }]).at(-1)).toBe(false);
    expect(run([...pausedThenEnded, { server: true, state: 'playing', position: 179 }, { server: true, state: 'ended', position: 180 }]).at(-1)).toBe(false);
    expect(run([
      { state: 'paused', position: 60 },
      { server: true, state: 'paused', position: 60 },
      { server: true, state: 'playing', position: 60 },
    ]).at(-1)).toBe(false);
  });

  test('a seek back after the engine\'s end and before the server\'s clears the end; the next end counts', () => {
    const ended: Step[] = [{ state: 'playing', position: 179.5 }, { state: 'ended', position: 180 }];
    // Info open through the end, then a seek back that plays: closing Info finds no end.
    expect(run([...ended, { state: 'buffering', position: 60 }, { state: 'playing', position: 60 }]).at(-1)).toBe(false);
    expect(run([...ended, { state: 'playing', position: 60 }, { state: 'playing', position: 179.5 }, { state: 'ended', position: 180 }]).at(-1)).toBe(true);
    // The same seek back while paused, with no playing report.
    expect(run([...ended, { state: 'paused', position: 60 }]).at(-1)).toBe(false);
    expect(run([...ended, { state: 'paused', position: 60 }, { server: true, state: 'paused', position: 60 }]).at(-1)).toBe(false);
  });
});

test('credits with a scene after them start Up Next where an episode without credits would', () => {
  const credits: PlaybackPlan['markers'] = [{ kind: 'credits', startSeconds: 120, endSeconds: 140 }];
  expect(upNextStart(credits, 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
  expect(upNextStart([{ kind: 'intro', startSeconds: 4, endSeconds: 12 }, ...credits], 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
  // Unflagged credits are the tail credits only when they reach the known end.
  expect(upNextStart([{ kind: 'credits', startSeconds: 150, endSeconds: 180 }], 180, 10)).toEqual({ seconds: 150, source: 'credits' });
  expect(upNextStart([{ kind: 'credits', startSeconds: 120, endSeconds: 179 }], 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
  expect(upNextStart([{ kind: 'credits', startSeconds: 120, endSeconds: 179, final: true }], 180, 10)).toEqual({ seconds: 120, source: 'credits' });
  // With the duration unknown only flagged tail credits count.
  for (const unknown of [0, Number.NaN]) {
    expect(upNextStart(credits, unknown, 10)).toBeNull();
    expect(upNextStart([{ ...credits[0]!, final: true }], unknown, 10)).toEqual({ seconds: 120, source: 'credits' });
  }
});

test.each([5000, 20_000, 30_000])('the chosen %d ms countdown survives a pause and resumes with its remaining time', countdownMs => {
  const running = tickUpNext(UP_NEXT_INITIAL, { ...frame, countdownMs });
  const paused = tickUpNext(running, { ...frame, now: 1100, playing: false });
  expect(paused.clock.remainingMs).toBe(countdownMs - 1000);
  const resumed = tickUpNext(paused, { ...frame, now: 5000 });
  expect(tickUpNext(resumed, { ...frame, now: 3999 + countdownMs })).toBe(resumed);
  expect(tickUpNext(resumed, { ...frame, now: 4000 + countdownMs }).phase).toBe('advance');
});

describe('returning to detail at playback end', () => {
  const movie = { id: 'movie', kind: 'movie', showId: '' };
  const episode = { id: 'episode', kind: 'episode', showId: 'show' };
  const ended = { title: movie, ended: true, excluded: false, nextPending: false };

  test('returns to the movie or the episode’s show', () => {
    expect(endReturnTitle(ended)).toBe('movie');
    expect(endReturnTitle({ ...ended, title: episode })).toBe('show');
    expect(endReturnTitle({ ...ended, title: { ...episode, showId: '' } })).toBeNull();
  });

  test('waits for natural end and for Up Next to finish deciding', () => {
    expect(endReturnTitle({ ...ended, ended: false })).toBeNull();
    expect(endReturnTitle({ ...ended, title: episode, nextPending: true })).toBeNull();
    expect(endReturnTitle({ ...ended, title: episode, nextPending: false })).toBe('show');
  });

  test('leaves excluded playback and non-video titles in place', () => {
    expect(endReturnTitle({ ...ended, excluded: true })).toBeNull();
    expect(endReturnTitle({ ...ended, title: { ...movie, kind: 'album' } })).toBeNull();
    expect(endReturnTitle({ ...ended, title: { ...episode, kind: 'track' } })).toBeNull();
  });
});

test('recap and preview do not move Up Next away from final credits', () => {
  const recap = { kind: 'recap', startSeconds: 0, endSeconds: 15 } as const;
  const preview = { kind: 'preview', startSeconds: 170, endSeconds: 180 } as const;
  expect(upNextStart([recap, { kind: 'credits', startSeconds: 160, endSeconds: 168, final: true }, preview], 180, 10))
    .toEqual({ seconds: 160, source: 'credits' });
  expect(upNextStart([recap, preview], 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
});

test('Up Next recognizes inferred tail credits before an uninterrupted preview', () => {
  const credits = { kind: 'credits', startSeconds: 150, endSeconds: 170 } as const;
  const preview = { kind: 'preview', startSeconds: 170, endSeconds: 180 } as const;
  expect(upNextStart([credits, preview], 180, 10)).toEqual({ seconds: 150, source: 'credits' });
  expect(upNextStart([credits, { ...preview, startSeconds: 172 }], 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
});

describe('credits followed by more of the episode', () => {
  // Shapes from a 24-episode anime: an intro, then credits that end before a next-episode preview.
  const intro = { kind: 'intro', startSeconds: 90, endSeconds: 179 } as const;
  const shapes = [
    { name: 'a 9.7 s scene', duration: 1397.688, credits: { kind: 'credits', startSeconds: 1334.999, endSeconds: 1388 } },
    { name: 'a 5 s scene', duration: 1397.688, credits: { kind: 'credits', startSeconds: 1334.999, endSeconds: 1392.688 } },
    { name: 'a 38.8 s scene', duration: 1397.772, credits: { kind: 'credits', startSeconds: 1301, endSeconds: 1359 } },
    { name: 'mid-episode credits only', duration: 1397.688, credits: { kind: 'credits', startSeconds: 600, endSeconds: 690 } },
  ] as const;

  /** What chrome.tsx hands to Up Next at a position seen at `now`. */
  const at = (markers: PlaybackPlan['markers'], duration: number, position: number, now: number, countdown = 10) => {
    const source = upNextDue(upNextStart(markers, duration, countdown), markers, position);
    return { ...frame, now, countdownMs: countdown * 1000, startSource: source,
      endIn: source === 'fallback' ? { ms: (duration - position) * 1000, at: now, rate: 1 } : null };
  };

  test.each(shapes)('$name: the card starts the countdown before the end, as without credits', ({ duration, credits }) => {
    for (const countdown of [5, 10, 20]) {
      const start = upNextStart([intro, credits], duration, countdown);
      expect(start?.source).toBe('fallback');
      expect(start?.seconds).toBeCloseTo(duration - countdown, 6);
      expect(start).toEqual(upNextStart([intro], duration, countdown));
    }
  });

  test('Skip credits keeps the credits: the card shows after them with the time left', () => {
    const [short, , long] = shapes;
    const due = (shape: typeof short | typeof long, countdown: number, position: number) =>
      upNextDue(upNextStart([intro, shape.credits], shape.duration, countdown), [intro, shape.credits], position);
    // 9.7 s after the credits: a 5 s card is due at its start; 10 and 20 s cards wait for the credits to end.
    expect(due(short, 5, 1392.6)).toBeNull();
    expect(due(short, 5, 1392.688)).toBe('fallback');
    for (const countdown of [10, 20]) {
      expect(due(short, countdown, short.duration - countdown)).toBeNull();
      expect(due(short, countdown, 1387.999)).toBeNull();
      expect(due(short, countdown, 1388)).toBe('fallback');
    }
    // 38.8 s after the credits: every card is due at its own start.
    for (const countdown of [5, 10, 20]) {
      expect(due(long, countdown, long.duration - countdown - 0.1)).toBeNull();
      expect(due(long, countdown, long.duration - countdown)).toBe('fallback');
    }
    // Skip credits, by button or automatically, keeps working for the whole range.
    const markers = [intro, short.credits];
    const start = upNextStart(markers, short.duration, 20);
    for (const position of [1340, 1380, 1387.9]) {
      expect(playbackSkip(markers, position, defaultPlaybackChoices, true, start, new Set()))
        .toEqual({ mode: 'button', action: { kind: 'credits', toSeconds: 1388 } });
      const automatic = { ...defaultPlaybackChoices, skipCredits: 'automatic' } as const;
      expect(playbackSkip(markers, position, automatic, true, start, new Set())?.action).toEqual({ kind: 'credits', toSeconds: 1388 });
    }
  });

  test('an automatic skip that lands inside the window shows the card with the time left', () => {
    const { duration, credits } = shapes[0];
    const markers = [intro, credits];
    expect(tickUpNext(UP_NEXT_INITIAL, at(markers, duration, 1335, 0, 20))).toBe(UP_NEXT_INITIAL);
    const landed = tickUpNext(UP_NEXT_INITIAL, at(markers, duration, 1388, 100, 20));
    expect(landed.phase).toBe('counting');
    expect(landed.clock.durationMs).toBe(20_000);
    expect(landed.clock.remainingMs).toBeCloseTo(9688, 3);
  });

  test('credits that start after the card is up hide it until they end', () => {
    const duration = 1397.688;
    const late = { kind: 'credits', startSeconds: 1390, endSeconds: 1395 } as const;
    const markers = [intro, late];
    const up = tickUpNext(UP_NEXT_INITIAL, at(markers, duration, 1380, 100, 20));
    expect(up.phase).toBe('counting');
    const hidden = tickUpNext(up, at(markers, duration, 1390, 10_100, 20));
    expect(hidden).toBe(UP_NEXT_INITIAL);
    expect(playbackSkip(markers, 1390, defaultPlaybackChoices, true, upNextStart(markers, duration, 20), new Set()))
      .toEqual({ mode: 'button', action: { kind: 'credits', toSeconds: 1395 } });
    const back = tickUpNext(hidden, at(markers, duration, 1395, 15_100, 20));
    expect(back.clock.remainingMs).toBeCloseTo(2688, 3);
  });

  test('credits that run almost to the end without being final leave the card only the moment after them', () => {
    const duration = 1397.688;
    const markers = [intro, { kind: 'credits', startSeconds: 1335, endSeconds: 1397.5 } as const];
    expect(upNextDue(upNextStart(markers, duration, 10), markers, 1397.4)).toBeNull();
    expect(upNextDue(upNextStart(markers, duration, 10), markers, 1397.5)).toBe('fallback');
    // The end advances with or without a card.
    expect(tickUpNext(UP_NEXT_INITIAL, { ...at(markers, duration, 1397.688, 100), playing: false, ended: true }).phase).toBe('advance');
  });

  test.each(shapes)('$name: the countdown reaches zero at the real end, where the next episode starts', ({ duration, credits }) => {
    const markers = [intro, credits];
    const start = upNextStart(markers, duration, 10)!;
    const first = Math.max(start.seconds, credits.endSeconds < duration && credits.endSeconds > start.seconds ? credits.endSeconds : 0);
    expect(tickUpNext(UP_NEXT_INITIAL, at(markers, duration, start.seconds - 0.5, 0))).toBe(UP_NEXT_INITIAL);
    const running = tickUpNext(UP_NEXT_INITIAL, at(markers, duration, first, 100));
    expect(running.phase).toBe('counting');
    expect(running.clock.remainingMs).toBeCloseTo((duration - first) * 1000, 3);
    // Reports along the way agree with the clock and change nothing.
    const later = (seconds: number) => at(markers, duration, first + seconds, 100 + seconds * 1000);
    expect(tickUpNext(running, later(1))).toBe(running);
    expect(tickUpNext(running, later(duration - first - 0.2))).toBe(running);
    expect(tickUpNext(running, { ...later(duration - first), playing: false, ended: true }).phase).toBe('advance');
  });

  test('pausing holds the countdown, resuming takes the time left, Keep watching dismisses it', () => {
    const { duration, credits } = shapes[2];
    const markers = [intro, credits];
    const running = tickUpNext(UP_NEXT_INITIAL, at(markers, duration, duration - 10, 100));
    const paused = tickUpNext(running, { ...at(markers, duration, duration - 6, 4100), playing: false });
    expect(paused.clock.startedAt).toBeNull();
    expect(paused.clock.remainingMs).toBeCloseTo(6000, 3);
    expect(tickUpNext(paused, { ...at(markers, duration, duration - 6, 60_000), playing: false })).toBe(paused);
    const resumed = tickUpNext(paused, at(markers, duration, duration - 6, 60_000));
    expect(resumed.clock.startedAt).toBe(60_000);
    expect(resumed.clock.remainingMs).toBeCloseTo(6000, 3);
    const dismissed = dismissUpNext(running);
    expect(tickUpNext(dismissed, { ...at(markers, duration, duration, 30_000), playing: false, ended: true })).toBe(dismissed);
  });

  test('final credits keep starting the card at the credits', () => {
    const final = { kind: 'credits', startSeconds: 1335, endSeconds: 1397.781, final: true } as const;
    expect(upNextStart([intro, final], 1397.772, 10)).toEqual({ seconds: 1335, source: 'credits' });
    expect(upNextStart([intro, final], 1397.781, 10)).toEqual({ seconds: 1335, source: 'credits' });
    expect(upNextDue(upNextStart([intro, final], 1397.772, 10), [intro, final], 1340)).toBe('credits');
  });
});

describe('a fallback countdown runs to the end of the title', () => {
  const fallback = (ms: number, now: number, rate = 1, extra: Partial<typeof frame> = {}) =>
    ({ ...frame, now, startSource: 'fallback' as const, endIn: { ms, at: now, rate }, ...extra });
  /** The seconds the card shows at `now`, as CountdownText rounds them. */
  const shown = (state: ReturnType<typeof tickUpNext>, now: number) => Math.ceil((state.clock.startedAt === null
    ? state.clock.remainingMs : Math.max(0, state.clock.startedAt + state.clock.remainingMs - now)) / 1000);
  /** Position reports every `step` ms of wall time at a rate, with a late report now and then. */
  const play = (rate: number, step: number, lateMs = 0) => {
    let state = tickUpNext(UP_NEXT_INITIAL, fallback(10_000, 0, rate));
    const seen: number[] = [shown(state, 0)];
    for (let wall = step; wall <= 10_000 / rate + 500; wall += step) {
      // A report seen `late` ms after its position was read: its time left is that much too long.
      const late = wall % (3 * step) === 0 ? lateMs : 0;
      const ms = Math.max(0, 10_000 - (wall - late) * rate);
      if (ms > 0) state = tickUpNext(state, fallback(ms, wall, rate));
      else state = tickUpNext(state, fallback(0, wall, rate));
      for (let t = wall; t < wall + step; t += 50) seen.push(shown(state, t));
    }
    return { state, seen };
  };

  test('the start follows the chosen countdown and never comes before the middle of a short title', () => {
    expect(upNextStart(undefined, 1397.688, 5)?.seconds).toBeCloseTo(1392.688, 6);
    expect(upNextStart(undefined, 1397.688, 20)?.seconds).toBeCloseTo(1377.688, 6);
    expect(upNextStart(undefined, 30, 20)).toEqual({ seconds: 15, source: 'fallback' });
    expect(upNextStart(undefined, 0, 20)).toBeNull();
  });

  test('a short title counts down from the middle to its end', () => {
    const short = tickUpNext(UP_NEXT_INITIAL, fallback(15_000, 100, 1, { countdownMs: 20_000 }));
    expect(short.clock).toEqual({ durationMs: 20_000, remainingMs: 15_000, startedAt: 100 });
    const long = tickUpNext(UP_NEXT_INITIAL, fallback(25_000, 100, 1, { countdownMs: 20_000 }));
    expect(long.clock).toEqual({ durationMs: 25_000, remainingMs: 25_000, startedAt: 100 });
  });

  test.each([0.5, 1, 2])('at %dx the shown seconds only go down and reach zero at the end', rate => {
    const { state, seen } = play(rate, 1000, 400);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeLessThanOrEqual(seen[i - 1]!);
    expect(seen[0]).toBe(Math.ceil(10 / rate));
    expect(seen.at(-1)).toBe(0);
    expect(state.clock).toMatchObject({ remainingMs: 0, startedAt: null });
    // It reached zero within the last report of the end.
    const zeroAt = seen.indexOf(0) * 50 - 50;
    expect(Math.abs(zeroAt - 10_000 / rate)).toBeLessThanOrEqual(1050);
  });

  test('a start inside the last seconds shows only the time left; a start at the end holds at zero at once', () => {
    expect(tickUpNext(UP_NEXT_INITIAL, fallback(4000, 100)).clock).toEqual({ durationMs: 10_000, remainingMs: 4000, startedAt: 100 });
    expect(tickUpNext(UP_NEXT_INITIAL, fallback(0, 100)).clock).toEqual({ durationMs: 10_000, remainingMs: 0, startedAt: null });
  });

  test('a seek inside the tail sets the clock; a seek back before the start returns to waiting', () => {
    const running = tickUpNext(UP_NEXT_INITIAL, fallback(10_000, 0));
    expect(tickUpNext(running, fallback(4000, 1000)).clock).toEqual({ durationMs: 10_000, remainingMs: 4000, startedAt: 1000 });
    expect(tickUpNext(running, fallback(12_000, 1000)).clock).toEqual({ durationMs: 12_000, remainingMs: 12_000, startedAt: 1000 });
    expect(tickUpNext(running, { ...frame, now: 1000, startSource: null, endIn: null })).toBe(UP_NEXT_INITIAL);
  });

  test('a stall without waiting: short ones are absorbed, a longer one raises the time left', () => {
    const running = tickUpNext(UP_NEXT_INITIAL, fallback(10_000, 0));
    // The position stopped at 8 s left from 2 s on; reports keep saying 8 s.
    expect(tickUpNext(running, fallback(8000, 2900))).toBe(running);
    const raised = tickUpNext(running, fallback(8000, 3100));
    expect(raised.clock).toEqual({ durationMs: 10_000, remainingMs: 8000, startedAt: 3100 });
  });

  test('a seek while paused inside the tail moves the held count, also after zero', () => {
    const running = tickUpNext(UP_NEXT_INITIAL, fallback(10_000, 0));
    const paused = tickUpNext(running, fallback(7000, 3000, 1, { playing: false }));
    expect(paused.clock).toEqual({ durationMs: 10_000, remainingMs: 7000, startedAt: null });
    expect(tickUpNext(paused, fallback(7000, 9000, 1, { playing: false }))).toBe(paused);
    expect(tickUpNext(paused, fallback(3000, 9000, 1, { playing: false })).clock).toEqual({ durationMs: 10_000, remainingMs: 3000, startedAt: null });
    expect(tickUpNext(paused, fallback(12_000, 9000, 1, { playing: false })).clock).toEqual({ durationMs: 12_000, remainingMs: 12_000, startedAt: null });
    const zero = tickUpNext(running, fallback(0, 10_000));
    // At zero, a seek back while paused shows the time left again; a reading within a second of the end does not.
    expect(tickUpNext(zero, fallback(900, 11_000, 1, { playing: false }))).toBe(zero);
    const back = tickUpNext(zero, fallback(5000, 11_000, 1, { playing: false }));
    expect(back.clock).toEqual({ durationMs: 10_000, remainingMs: 5000, startedAt: null });
    expect(tickUpNext(back, fallback(5000, 12_000)).clock).toEqual({ durationMs: 10_000, remainingMs: 5000, startedAt: 12_000 });
  });

  test('after zero a late report does not start the count again; a seek back or the end of a stall does', () => {
    const running = tickUpNext(UP_NEXT_INITIAL, fallback(10_000, 0));
    const zero = tickUpNext(running, fallback(400, 10_000));
    expect(zero.clock).toEqual({ durationMs: 10_000, remainingMs: 0, startedAt: null });
    expect(tickUpNext(zero, fallback(800, 10_200))).toBe(zero);
    expect(tickUpNext(zero, fallback(1000, 10_400))).toBe(zero);
    // A seek back inside the window while playing.
    expect(tickUpNext(zero, fallback(6000, 10_400)).clock).toEqual({ durationMs: 10_000, remainingMs: 6000, startedAt: 10_400 });
    // A stall nobody reported: the count ran out at 10 s with the picture still 3 s from the end; the next report
    // shows it and the count runs to the real end.
    expect(tickUpNext(zero, fallback(3000, 14_000)).clock).toEqual({ durationMs: 10_000, remainingMs: 3000, startedAt: 14_000 });
  });

  describe('an explicit seek, a speed change or a duration change sets the clock from the report', () => {
    /** A report on a timeline basis (speed, duration and seek count). */
    const on = (basis: string, ms: number, now: number, rate = 1, extra: Partial<typeof frame> = {}) =>
      ({ ...fallback(ms, now, rate, extra), endIn: { ms, at: now, rate, basis } });

    test('1x to 0.75x with 2.4 s of the title left: the count becomes 3.2 s', () => {
      const running = tickUpNext(UP_NEXT_INITIAL, on('1|180|0', 10_000, 0));
      const late = tickUpNext(running, on('1|180|0', 2400, 7600));
      expect(late).toBe(running);
      const slower = tickUpNext(late, on('0.75|180|0', 2400, 7600, 0.75));
      expect(slower.clock).toEqual({ durationMs: 10_000, remainingMs: 3200, startedAt: 7600, basis: '0.75|180|0' });
      // Paused, the change moves the held count the same way.
      const paused = tickUpNext(running, on('1|180|0', 2400, 7600, 1, { playing: false }));
      expect(tickUpNext(paused, on('0.75|180|0', 2400, 8000, 0.75, { playing: false })).clock)
        .toEqual({ durationMs: 10_000, remainingMs: 3200, startedAt: null, basis: '0.75|180|0' });
    });

    test('a seek back from zero to 0.8 s before the end shows 0.8 s again, playing or paused', () => {
      const running = tickUpNext(UP_NEXT_INITIAL, on('1|180|0', 10_000, 0));
      const zero = tickUpNext(running, on('1|180|0', 0, 10_000));
      expect(zero.clock).toMatchObject({ remainingMs: 0, startedAt: null });
      expect(tickUpNext(zero, on('1|180|1', 800, 11_000)).clock)
        .toEqual({ durationMs: 10_000, remainingMs: 800, startedAt: 11_000, basis: '1|180|1' });
      expect(tickUpNext(zero, on('1|180|1', 800, 11_000, 1, { playing: false })).clock)
        .toEqual({ durationMs: 10_000, remainingMs: 800, startedAt: null, basis: '1|180|1' });
    });

    test('a small seek inside the count sets it exactly, forward or back', () => {
      const running = tickUpNext(UP_NEXT_INITIAL, on('1|180|0', 10_000, 0));
      expect(tickUpNext(running, on('1|180|1', 6500, 3000)).clock).toMatchObject({ remainingMs: 6500, startedAt: 3000 });
      expect(tickUpNext(running, on('1|180|1', 7900, 3000)).clock).toMatchObject({ remainingMs: 7900, startedAt: 3000 });
    });

    test('a duration change sets the count from the new end', () => {
      const running = tickUpNext(UP_NEXT_INITIAL, on('1|180|0', 10_000, 0));
      expect(tickUpNext(running, on('1|180.6|0', 8600, 2000)).clock).toMatchObject({ remainingMs: 8600, startedAt: 2000 });
    });

    test('on one basis, ordinary reports keep the tolerance', () => {
      const running = tickUpNext(UP_NEXT_INITIAL, on('1|180|0', 10_000, 0));
      expect(tickUpNext(running, on('1|180|0', 8800, 2000))).toBe(running);
      const zero = tickUpNext(running, on('1|180|0', 0, 10_000));
      expect(tickUpNext(zero, on('1|180|0', 900, 10_200))).toBe(zero);
    });
  });

  /** The chrome and the hook in their real order: each report becomes a reading (kept, with the time it was
   * first seen, while nothing in it changes), then the model ticks on it. Time left 10 s at 0 ms. */
  const wired = () => {
    let reading = READING_INITIAL;
    let state = UP_NEXT_INITIAL;
    let seekWatch: ReturnType<typeof watchUpNextSeek> | undefined;
    return (now: number, endInMs: number, step: { generation?: number; target?: number; waiting?: boolean;
      playing?: boolean; available?: boolean; rate?: number } = {}) => {
      const { generation = 0, target = null, waiting = false, playing = true, available = true, rate = 1 } = step;
      seekWatch = watchUpNextSeek(seekWatch, { sessionId: 'episode', seekGeneration: generation, seekTarget: target,
        waiting, state: waiting ? 'buffering' : playing ? 'playing' : 'paused' });
      reading = readUpNext(reading, { endInMs: target === null ? endInMs : null, rate, end: 180,
        landedSeeks: seekWatch.landed, playing, available }, now);
      state = tickUpNext(state, { ...frame, now, startSource: 'fallback', endIn: reading.endIn, playing, available });
      return state;
    };
  };

  describe('a seek through the chrome, in the order the reports arrive', () => {
    /** Counted down to zero at 10 s, from 10 s left at 0 ms with a report each second. */
    const atZero = () => {
      const report = wired();
      for (let now = 0; now <= 10_000; now += 1000) report(now, 10_000 - now);
      expect(report(10_200, 0).clock).toMatchObject({ remainingMs: 0, startedAt: null });
      return report;
    };

    test('old position reports before the seek lands leave the rebase for the real landing', () => {
      const report = wired();
      report(0, 10_000);
      expect(report(10_000, 550).clock.remainingMs).toBe(0);
      report(10_100, 550, { available: false });
      report(10_200, 450, { available: false });
      expect(report(11_600, 450).clock.remainingMs).toBe(0);
      expect(report(12_200, 800, { generation: 1 }).clock).toMatchObject({ remainingMs: 800, startedAt: 12_200 });
    });

    test('a local seek rebases when its target clears, even without a new generation', () => {
      const report = atZero();
      report(10_500, 900, { target: 179.1, available: false, waiting: true, playing: false });
      report(10_700, 800, { available: false });
      expect(report(11_000, 800).clock).toMatchObject({ remainingMs: 800, startedAt: 11_000 });
    });

    test('a new generation stays pending through a buffering report without a target', () => {
      const report = atZero();
      report(10_500, 0, { generation: 1, available: false, waiting: true, playing: false });
      expect(report(11_200, 800, { generation: 1 }).clock).toMatchObject({ remainingMs: 800, startedAt: 11_200 });
    });

    test('paused, a seek back from zero shows the held time left once it lands', () => {
      const report = atZero();
      report(10_400, 0, { playing: false });
      report(10_500, 800, { target: 179.2, playing: false, available: false });
      expect(report(11_000, 800, { playing: false }).clock).toMatchObject({ remainingMs: 800, startedAt: null });
    });

    test('a confirmed seek at the same position rebases immediately', () => {
      const report = wired();
      report(0, 10_000);
      expect(report(10_000, 800).clock.remainingMs).toBe(0);
      expect(report(10_200, 800, { generation: 1 }).clock).toMatchObject({ remainingMs: 800, startedAt: 10_200 });
    });
  });

  describe('through a stall (apart from uninterrupted playback, where the seconds only go down)', () => {
    /** Reports every second for 10 s of title; the picture stops for 3 s after 3 s, so the end comes at 13 s.
     * During the stall the reports repeat the same position, so the reading keeps the time it was first seen. */
    const stalled = (waiting: boolean) => {
      const report = wired();
      let state = report(0, 10_000);
      const seen: number[] = [];
      for (let wall = 1000; wall <= 14_000; wall += 1000) {
        const left = Math.max(0, 10_000 - (wall <= 3000 ? wall : wall <= 6000 ? 3000 : wall - 3000));
        const inStall = wall > 3000 && wall <= 6000;
        state = report(wall, left, { playing: !(waiting && inStall) });
        for (let t = wall; t < wall + 1000; t += 50) seen.push(shown(state, t));
      }
      const rise = seen.findIndex((value, i) => i > 0 && value > seen[i - 1]!);
      return { state, seen, rises: seen.filter((value, i) => i > 0 && value > seen[i - 1]!).length, riseAt: rise < 0 ? null : 1000 + rise * 50 };
    };

    test('a stall the player reports as waiting holds the count at the time left, then it goes on down', () => {
      const { seen, rises, state } = stalled(true);
      expect(rises).toBe(0);
      expect(seen.slice(60, 120).every(value => value === 7)).toBe(true);
      expect(state.clock).toMatchObject({ remainingMs: 0, startedAt: null });
      // Zero within a report of the real end at 13 s.
      expect(Math.abs((seen.indexOf(0) + 20) * 50 - 13_000)).toBeLessThanOrEqual(1050);
    });

    test('a stall nobody reports lets the count run on, then raises it once when the picture moves again', () => {
      const { seen, rises, riseAt, state } = stalled(false);
      expect(rises).toBe(1);
      // The repeated position starts no new reading, so the count goes on falling through the stall; the first
      // report that moves (7 s) shows the real time left.
      expect(riseAt).toBe(7000);
      const top = seen.findIndex((value, i) => i > 0 && value > seen[i - 1]!);
      for (let i = top + 1; i < seen.length; i++) expect(seen[i]!).toBeLessThanOrEqual(seen[i - 1]!);
      expect(state.clock).toMatchObject({ remainingMs: 0, startedAt: null });
      expect(Math.abs((seen.indexOf(0) + 20) * 50 - 13_000)).toBeLessThanOrEqual(1050);
    });
  });

  test('the end advances whether it comes a little before or after zero', () => {
    const running = tickUpNext(UP_NEXT_INITIAL, fallback(10_000, 0));
    expect(tickUpNext(running, fallback(300, 9800, 1, { playing: false, ended: true })).phase).toBe('advance');
    const zero = tickUpNext(running, fallback(0, 10_100));
    expect(tickUpNext(zero, fallback(0, 10_300, 1, { playing: false, ended: true })).phase).toBe('advance');
    expect(tickUpNext(zero, fallback(0, 10_300, 1, { playing: false, ended: true, streak: 3 })).phase).toBe('confirm');
  });
});

describe('a downloaded file whose own end differs from its catalogue runtime', () => {
  const credits = { kind: 'credits', startSeconds: 130, endSeconds: 165 } as const;
  /** The start chrome.tsx computes from the plan's runtime and the engine's duration, with a 20 s countdown. */
  const startFor = (sessionId: string, duration: number, engineDuration?: number) =>
    upNextStart([credits], duration, 20, upNextEnd({ sessionId, duration, engineDuration }));
  /** The first reported position, a tenth of a second apart, where the card is due before the file ends. */
  const firstCard = (sessionId: string, duration: number, engineDuration: number) => {
    const start = startFor(sessionId, duration, engineDuration);
    for (let position = 0; position < engineDuration; position = Math.round((position + 0.1) * 10) / 10) {
      if (upNextDue(start, [credits], position)) return position;
    }
    return null;
  };

  test('a local end 11 s short of a 180 s runtime: the card shows when the credits end at 165 s', () => {
    expect(startFor('local-a', 180, 169)).toEqual({ seconds: 149, source: 'fallback' });
    expect(firstCard('local-a', 180, 169)).toBe(165);
  });

  test('a local end 40 s short of the runtime: the card starts 20 s before the file ends', () => {
    expect(startFor('local-a', 180, 140)).toEqual({ seconds: 120, source: 'fallback' });
    expect(firstCard('local-a', 180, 140)).toBe(120);
  });

  test('a local file longer than its runtime counts to its own end', () => {
    expect(startFor('local-a', 180, 200)).toEqual({ seconds: 180, source: 'fallback' });
  });

  test.each([undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY])('an engine duration of %p keeps the runtime', engineDuration => {
    expect(startFor('local-a', 180, engineDuration)).toEqual({ seconds: 160, source: 'fallback' });
  });

  test('a streamed multipart source keeps the full timeline while one part reports a shorter duration', () => {
    expect(startFor('session-1', 180, 60)).toEqual({ seconds: 160, source: 'fallback' });
    expect(firstCard('session-1', 180, 180)).toBe(165);
  });

  test('final credits still start the card at the credits on a shorter local file', () => {
    const final = { ...credits, endSeconds: 180, final: true } as const;
    expect(upNextStart([final], 180, 20, upNextEnd({ sessionId: 'local-a', duration: 180, engineDuration: 169 })))
      .toEqual({ seconds: 130, source: 'credits' });
  });

  // Known limits: the start follows the engine's duration as it is reported, so a late or changing duration moves it.
  test('a local duration corrected upward after the card is up hides it, and it returns at the new start', () => {
    const shortStart = startFor('local-a', 180, 140);
    const up = tickUpNext(UP_NEXT_INITIAL, { ...frame, startSource: upNextDue(shortStart, [credits], 120) });
    expect(up.phase).toBe('counting');
    const corrected = startFor('local-a', 180, 180);
    expect(corrected).toEqual({ seconds: 160, source: 'fallback' });
    const hidden = tickUpNext(up, { ...frame, now: 1100, startSource: upNextDue(corrected, [credits], 121) });
    expect(hidden).toBe(UP_NEXT_INITIAL);
    expect(upNextDue(corrected, [credits], 165)).toBe('fallback');
  });

  test('a shorter local duration first reported at the end of file: no card, the end of file advances', () => {
    // Until the engine knows the file's duration the card is placed from the runtime (155 s); the file ends at 140 s.
    const unknown = startFor('local-a', 180, undefined);
    for (const position of [100, 120, 139.9]) expect(upNextDue(unknown, [credits], position)).toBeNull();
    const atEnd = startFor('local-a', 180, 140);
    const state = tickUpNext(UP_NEXT_INITIAL, { ...frame, startSource: upNextDue(atEnd, [credits], 140), playing: false, ended: true });
    expect(state.phase).toBe('advance');
  });

  test('with no runtime the local duration alone places the card', () => {
    expect(upNextStart(undefined, 0, 20, upNextEnd({ sessionId: 'local-a', duration: 0, engineDuration: 100 })))
      .toEqual({ seconds: 80, source: 'fallback' });
  });
});

describe('one end for the card and its count', () => {
  test('the time left is measured to the same end as the start: a local file\'s own end', () => {
    const end = upNextEnd({ sessionId: 'local-a', duration: 180, engineDuration: 169 });
    expect(upNextTimeLeftMs('fallback', end, 165)).toBe(4000);
    expect(upNextTimeLeftMs('fallback', upNextEnd({ sessionId: 'session-1', duration: 180, engineDuration: 60 }), 170)).toBe(10_000);
    expect(upNextTimeLeftMs('fallback', end, 170)).toBe(0);
    expect(upNextTimeLeftMs('credits', end, 165)).toBeNull();
    expect(upNextTimeLeftMs(null, end, 165)).toBeNull();
  });
});
