import { describe, expect, test } from 'bun:test';
import { defaultPlaybackChoices } from '@vela/core';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';
import { playbackSkip } from '../src/widgets/player/skip-model';
import { dismissUpNext, END_WATCH_INITIAL, endReturnTitle, playbackActivity, tickUpNext, UP_NEXT_INITIAL, upNextDue, upNextEnd, upNextEnded, upNextStart, watchEnd } from '../src/widgets/player/up-next-model';

const frame = { now: 100, countdownMs: 10_000, available: true, startSource: 'credits' as const, playing: true, ended: false, streak: 0, promptAfter: 3 };

test('tail credits win over the first credits break and fallback starts 25 seconds from the end', () => {
  const markers: PlaybackPlan['markers'] = [
    { kind: 'intro', startSeconds: 4, endSeconds: 12 },
    { kind: 'credits', startSeconds: 120, endSeconds: 140 },
    { kind: 'credits', startSeconds: 160, endSeconds: 180, final: true },
  ];
  expect(upNextStart(markers, 180)).toEqual({ seconds: 160, source: 'credits' });
  expect(upNextStart(markers.slice(0, 2), 180)).toEqual({ seconds: 155, source: 'fallback' });
  expect(upNextStart(markers.slice(0, 1), 180)).toEqual({ seconds: 155, source: 'fallback' });
  expect(upNextStart(undefined, 20)).toEqual({ seconds: 10, source: 'fallback' });
  expect(upNextStart(undefined, 0)).toBeNull();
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
  const start = upNextStart(undefined, 180)!;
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
  expect(upNextStart(credits, 180)).toEqual({ seconds: 155, source: 'fallback' });
  expect(upNextStart([{ kind: 'intro', startSeconds: 4, endSeconds: 12 }, ...credits], 180)).toEqual({ seconds: 155, source: 'fallback' });
  // Unflagged credits are the tail credits only when they reach the known end.
  expect(upNextStart([{ kind: 'credits', startSeconds: 150, endSeconds: 180 }], 180)).toEqual({ seconds: 150, source: 'credits' });
  expect(upNextStart([{ kind: 'credits', startSeconds: 120, endSeconds: 179 }], 180)).toEqual({ seconds: 155, source: 'fallback' });
  expect(upNextStart([{ kind: 'credits', startSeconds: 120, endSeconds: 179, final: true }], 180)).toEqual({ seconds: 120, source: 'credits' });
  // With the duration unknown only flagged tail credits count.
  for (const unknown of [0, Number.NaN]) {
    expect(upNextStart(credits, unknown)).toBeNull();
    expect(upNextStart([{ ...credits[0]!, final: true }], unknown)).toEqual({ seconds: 120, source: 'credits' });
  }
});

test.each([5000, 20_000])('the chosen %d ms countdown survives a pause and resumes with its remaining time', countdownMs => {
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
  expect(upNextStart([recap, { kind: 'credits', startSeconds: 160, endSeconds: 168, final: true }, preview], 180))
    .toEqual({ seconds: 160, source: 'credits' });
  expect(upNextStart([recap, preview], 180)).toEqual({ seconds: 155, source: 'fallback' });
});

test('Up Next recognizes inferred tail credits before an uninterrupted preview', () => {
  const credits = { kind: 'credits', startSeconds: 150, endSeconds: 170 } as const;
  const preview = { kind: 'preview', startSeconds: 170, endSeconds: 180 } as const;
  expect(upNextStart([credits, preview], 180)).toEqual({ seconds: 150, source: 'credits' });
  expect(upNextStart([credits, { ...preview, startSeconds: 172 }], 180)).toEqual({ seconds: 155, source: 'fallback' });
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

  /** The start source chrome.tsx hands to Up Next at a position. */
  const sourceAt = (markers: PlaybackPlan['markers'], duration: number, position: number) =>
    upNextDue(upNextStart(markers, duration), markers, position);
  /** Where the card first shows: its start, or the end of credits still running then. */
  const firstDue = (duration: number, credits: (typeof shapes)[number]['credits']) => {
    const start = duration - 25;
    return start >= credits.startSeconds && start < credits.endSeconds ? credits.endSeconds : start;
  };

  test.each(shapes)('$name: the card starts 25 seconds from the end, as without credits', ({ duration, credits }) => {
    const start = upNextStart([intro, credits], duration);
    expect(start?.source).toBe('fallback');
    expect(start?.seconds).toBeCloseTo(duration - 25, 6);
    expect(start).toEqual(upNextStart([intro], duration));
  });

  test.each(shapes)('$name: the card waits for running credits, then holds at zero until the real end', ({ duration, credits }) => {
    const markers = [intro, credits];
    const first = firstDue(duration, credits);
    const at = (position: number) => ({ ...frame, startSource: sourceAt(markers, duration, position) });
    expect(tickUpNext(UP_NEXT_INITIAL, at(duration - 26))).toBe(UP_NEXT_INITIAL);
    expect(tickUpNext(UP_NEXT_INITIAL, at(first - 0.01))).toBe(UP_NEXT_INITIAL);
    const running = tickUpNext(UP_NEXT_INITIAL, at(first));
    expect(running).toEqual({ phase: 'counting', clock: { durationMs: 10_000, startedAt: 100, remainingMs: 10_000 } });
    const held = tickUpNext(running, { ...at(first + 10), now: 10_100 });
    expect(held).toEqual({ phase: 'counting', clock: { durationMs: 10_000, startedAt: null, remainingMs: 0 } });
    expect(tickUpNext(held, { ...at(duration - 0.5), now: 23_100 })).toBe(held);
    expect(tickUpNext(held, { ...at(duration), now: 24_100, playing: false, ended: true }).phase).toBe('advance');
  });

  test('Skip credits keeps credits that are still running when the card is due', () => {
    // 9.7 s after the credits: the card waits for them to end at 1388 s; 38.8 s after them it starts on time.
    const [short, five, long] = shapes;
    expect(sourceAt([intro, short.credits], short.duration, short.duration - 25)).toBeNull();
    expect(sourceAt([intro, short.credits], short.duration, 1387.999)).toBeNull();
    expect(sourceAt([intro, short.credits], short.duration, 1388)).toBe('fallback');
    expect(sourceAt([intro, five.credits], five.duration, 1392.6)).toBeNull();
    expect(sourceAt([intro, five.credits], five.duration, 1392.688)).toBe('fallback');
    expect(sourceAt([intro, long.credits], long.duration, long.duration - 25)).toBe('fallback');
    const markers = [intro, short.credits];
    const start = upNextStart(markers, short.duration);
    const automatic = { ...defaultPlaybackChoices, skipCredits: 'automatic' } as const;
    for (const position of [1340, 1380, 1387.9]) {
      expect(playbackSkip(markers, position, defaultPlaybackChoices, true, start, new Set()))
        .toEqual({ mode: 'button', action: { kind: 'credits', toSeconds: 1388 } });
      expect(playbackSkip(markers, position, automatic, true, start, new Set())?.action).toEqual({ kind: 'credits', toSeconds: 1388 });
    }
  });

  test('credits that start after the card is up hide it until they end', () => {
    const duration = 1397.688;
    const markers = [intro, { kind: 'credits', startSeconds: 1385, endSeconds: 1390 } as const];
    expect(sourceAt(markers, duration, 1380)).toBe('fallback');
    const up = tickUpNext(UP_NEXT_INITIAL, { ...frame, startSource: sourceAt(markers, duration, 1380) });
    expect(tickUpNext(up, { ...frame, now: 5100, startSource: sourceAt(markers, duration, 1385) })).toBe(UP_NEXT_INITIAL);
    expect(playbackSkip(markers, 1385, defaultPlaybackChoices, true, upNextStart(markers, duration), new Set()))
      .toEqual({ mode: 'button', action: { kind: 'credits', toSeconds: 1390 } });
    expect(sourceAt(markers, duration, 1390)).toBe('fallback');
  });

  test('credits that run almost to the end without being final leave the card only the moment after them', () => {
    const duration = 1397.688;
    const markers = [intro, { kind: 'credits', startSeconds: 1335, endSeconds: 1397.5 } as const];
    expect(sourceAt(markers, duration, 1397.4)).toBeNull();
    expect(sourceAt(markers, duration, 1397.5)).toBe('fallback');
    expect(tickUpNext(UP_NEXT_INITIAL, { ...frame, startSource: null, playing: false, ended: true }).phase).toBe('advance');
  });

  test('pausing holds the countdown and Keep watching dismisses it to the end', () => {
    const { duration, credits } = shapes[2];
    const startSource = sourceAt([intro, credits], duration, duration - 20);
    expect(startSource).toBe('fallback');
    const running = tickUpNext(UP_NEXT_INITIAL, { ...frame, startSource });
    const paused = tickUpNext(running, { ...frame, startSource, now: 4100, playing: false });
    expect(paused.clock).toEqual({ durationMs: 10_000, remainingMs: 6000, startedAt: null });
    expect(tickUpNext(paused, { ...frame, startSource, now: 60_000, playing: false })).toBe(paused);
    const dismissed = dismissUpNext(running);
    expect(tickUpNext(dismissed, { ...frame, startSource, now: 30_000, playing: false, ended: true })).toBe(dismissed);
  });

  test('final credits keep starting the card at the credits', () => {
    const final = { kind: 'credits', startSeconds: 1335, endSeconds: 1397.781, final: true } as const;
    expect(upNextStart([intro, final], 1397.772)).toEqual({ seconds: 1335, source: 'credits' });
    expect(upNextStart([intro, final], 1397.781)).toEqual({ seconds: 1335, source: 'credits' });
  });
});

describe('a downloaded file whose own end differs from its catalogue runtime', () => {
  const credits = { kind: 'credits', startSeconds: 130, endSeconds: 165 } as const;
  /** The start chrome.tsx computes from the plan's runtime and the engine's duration. */
  const startFor = (sessionId: string, duration: number, engineDuration?: number) =>
    upNextStart([credits], duration, upNextEnd({ sessionId, duration, engineDuration }));
  /** The first reported position, a tenth of a second apart, where the card is due before the file ends. */
  const firstCard = (sessionId: string, duration: number, engineDuration: number) => {
    const start = startFor(sessionId, duration, engineDuration);
    for (let position = 0; position < engineDuration; position = Math.round((position + 0.1) * 10) / 10) {
      if (upNextDue(start, [credits], position)) return position;
    }
    return null;
  };

  test('a local end 11 s short of a 180 s runtime: the card shows when the credits end at 165 s', () => {
    expect(startFor('local-a', 180, 169)).toEqual({ seconds: 144, source: 'fallback' });
    expect(firstCard('local-a', 180, 169)).toBe(165);
  });

  test('a local end 40 s short of the runtime: the card starts 25 s before the file ends', () => {
    expect(startFor('local-a', 180, 140)).toEqual({ seconds: 115, source: 'fallback' });
    expect(firstCard('local-a', 180, 140)).toBe(115);
  });

  test('a local file longer than its runtime counts to its own end', () => {
    expect(startFor('local-a', 180, 200)).toEqual({ seconds: 175, source: 'fallback' });
  });

  test.each([undefined, 0, -1, Number.NaN, Number.POSITIVE_INFINITY])('an engine duration of %p keeps the runtime', engineDuration => {
    expect(startFor('local-a', 180, engineDuration)).toEqual({ seconds: 155, source: 'fallback' });
  });

  test('a streamed multipart source keeps the full timeline while one part reports a shorter duration', () => {
    expect(startFor('session-1', 180, 60)).toEqual({ seconds: 155, source: 'fallback' });
    expect(firstCard('session-1', 180, 180)).toBe(165);
  });

  test('final credits still start the card at the credits on a shorter local file', () => {
    const final = { ...credits, endSeconds: 180, final: true } as const;
    expect(upNextStart([final], 180, upNextEnd({ sessionId: 'local-a', duration: 180, engineDuration: 169 })))
      .toEqual({ seconds: 130, source: 'credits' });
  });

  // Known limits: the start follows the engine's duration as it is reported, so a late or changing duration moves it.
  test('a local duration corrected upward after the card is up hides it, and it returns at the new start', () => {
    const shortStart = startFor('local-a', 180, 140);
    const up = tickUpNext(UP_NEXT_INITIAL, { ...frame, startSource: upNextDue(shortStart, [credits], 120) });
    expect(up.phase).toBe('counting');
    const corrected = startFor('local-a', 180, 180);
    expect(corrected).toEqual({ seconds: 155, source: 'fallback' });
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
    expect(upNextStart(undefined, 0, upNextEnd({ sessionId: 'local-a', duration: 0, engineDuration: 100 })))
      .toEqual({ seconds: 75, source: 'fallback' });
  });
});
