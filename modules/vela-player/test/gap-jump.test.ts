import { expect, test } from 'bun:test';
import { finiteTailTarget, gapJump, liveSeekLanding, playableBufferAhead, startupPosition, TINY_GAP_SECONDS } from '../web/engine/gap-jump';

test('a finite HLS seek to EOF leaves playable media in the final segment', () => {
  const start = 2760;
  const end = 2762.88;
  const ranges = [{ start, end: 2762.84 }];
  expect(startupPosition(end, ranges)).toBeNull();
  expect(startupPosition(finiteTailTarget(end, start, end), ranges)).toBe(2762.63);
  expect(finiteTailTarget(2762.87, start, end)).toBe(2762.63);
  expect(finiteTailTarget(2762.90, start, end)).toBe(2762.63);
  expect(finiteTailTarget(2762, start, end)).toBe(2762);
  expect(finiteTailTarget(2764, start, end)).toBe(2764);
  expect(finiteTailTarget(5, 4.9, 5)).toBe(4.9);
});

test('live startup lands inside appended media when the playlist leads the first frame', () => {
  expect(startupPosition(210, [{ start: 212, end: 248 }])).toBeCloseTo(212.01);
  expect(startupPosition(215, [{ start: 212, end: 248 }])).toBe(215);
  expect(startupPosition(210, [])).toBeNull();
});

test('a resumed remux starts inside its first playable range', () => {
  const resume = 169.461;
  expect(startupPosition(resume, [{ start: 170.265, end: 184.435 }])).toBeCloseTo(170.275, 5);
  expect(startupPosition(resume, [{ start: 165, end: 169.4 }])).toBeNull();
  expect(startupPosition(resume, [{ start: 169.46, end: 175 }])).toBe(resume);
});

test('a live start jumps the hole in front of its first media, however wide', () => {
  // The lab, November 2026: the playlist put the first segment at 0 s; its media began at 5 s.
  expect(gapJump(0, [{ start: 5, end: 29.976 }], true)).toBeCloseTo(5.01, 5);
  expect(gapJump(712, [{ start: 750, end: 790 }], true)).toBeCloseTo(750.01, 5);
});

test('once played, only a tiny hole is stepped over; a wide one is left to visible recovery', () => {
  expect(gapJump(10, [{ start: 10 + TINY_GAP_SECONDS - 0.05, end: 20 }], false)).toBeCloseTo(10.21, 5);
  expect(gapJump(10, [{ start: 15, end: 20 }], false)).toBeNull();
});

test('WebKit can open at zero without seeking across a gap it already tolerates', () => {
  expect(gapJump(0, [{ start: 0.083, end: 4 }], false, true)).toBeNull();
  expect(gapJump(0, [{ start: 0.084, end: 4 }], false, true)).toBeCloseTo(0.094);
  expect(gapJump(0, [{ start: 0.083, end: 4 }], false)).toBeCloseTo(0.093);
  expect(gapJump(2, [{ start: 2.083, end: 4 }], false, true)).toBeCloseTo(2.093);
});

test('a playhead inside (or at the edge of) buffered media stays where it is', () => {
  expect(gapJump(6, [{ start: 5, end: 30 }], true)).toBeNull();
  expect(gapJump(4.99, [{ start: 5, end: 30 }], true)).toBeNull();
  // Nothing ahead: still loading, nothing to jump to.
  expect(gapJump(40, [{ start: 5, end: 30 }], true)).toBeNull();
  expect(gapJump(0, [], true)).toBeNull();
});

test('the nearest media ahead is the one jumped to', () => {
  const ranges = [{ start: 60, end: 70 }, { start: 20, end: 30 }, { start: 2, end: 4 }];
  expect(gapJump(10, ranges, true)).toBeCloseTo(20.01, 5);
});

test('a tiny hole is stepped over from just short of the range before it', () => {
  // Seen on the mock: the playhead stopped at 1444.89, the next range began at 1445 after 1444.95.
  const ranges = [{ start: 1440.96, end: 1444.95 }, { start: 1445, end: 1480.95 }];
  expect(gapJump(1444.89, ranges, false)).toBeCloseTo(1445.01, 5);
  expect(gapJump(1444.89, ranges, true)).toBeCloseTo(1445.01, 5);
  // Well inside a range, with the next one far ahead: nothing to do, live start or not.
  expect(gapJump(1442, ranges, true)).toBeNull();
});

test('a rewind waits for the next fragment when the desired time is in a gap at the tail', () => {
  const live = { start: 1200, end: 1216 };
  const first = { start: 1140, end: 1143.96 };
  expect(liveSeekLanding(1143.985, [first, live])).toBeNull();
  expect(liveSeekLanding(1143.95, [first, live])).toBeNull();
  expect(liveSeekLanding(1143.985, [first, { start: 1144, end: 1148 }, live]))
    .toEqual({ position: 1144.01, bufferedEnd: 1148 });
  expect(liveSeekLanding(1142, [first, live])).toEqual({ position: 1142, bufferedEnd: 1143.96 });
});

test('the buffer budget counts media beyond rounding gaps and stops at real holes', () => {
  const ranges = [{ start: 88, end: 119.95 }, { start: 120, end: 148 }, { start: 160, end: 200 }];
  expect(playableBufferAhead(100, ranges)).toBe(48);
  expect(playableBufferAhead(119.98, ranges)).toBeCloseTo(28.02);
  expect(playableBufferAhead(151, ranges)).toBe(0);
  expect(playableBufferAhead(100, [])).toBe(0);
});
