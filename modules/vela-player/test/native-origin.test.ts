import { expect, test } from 'bun:test';
import { nativeOriginSeconds, nativeSeekTime } from '../web/engine/host/position';

test.each([
  { seekableStart: 660, nativePosition: 4244.28, nativeTarget: 4184.28 },
  { seekableStart: 4, nativePosition: 3588.28, nativeTarget: 3528.28 },
])('live rewind keeps the attached clock when the full window slides ($seekableStart)', ({
  seekableStart, nativePosition, nativeTarget,
}) => {
  // The plan opened at [656, 4256], and the seekable window already moved
  // four seconds by the time the element exposed it.
  const origin = nativeOriginSeconds({
    timelineOriginSeconds: 0, live: true, liveWindowStart: 656, seekableStart, legacyOffset: false, position: 4256,
  });
  const position = nativePosition + origin;
  expect(position).toBeCloseTo(4244.28, 6);

  // A later plan and the element's window have advanced again by seek time.
  const nextWindowStart = 664;
  const nextSeekableStart = seekableStart + 4;
  const target = nativeSeekTime(position - 60, origin);
  expect(position - 60).toBeGreaterThan(nextWindowStart);
  expect(target).toBeGreaterThan(nextSeekableStart);
  expect(target).toBeCloseTo(nativeTarget, 6);
});

test('a growing live window and live without seekable bounds keep the path origin', () => {
  expect(nativeOriginSeconds({
    timelineOriginSeconds: 0, live: true, liveWindowStart: 0, seekableStart: 0, legacyOffset: false, position: 30,
  })).toBe(0);
  expect(nativeOriginSeconds({
    timelineOriginSeconds: 0, live: true, liveWindowStart: 120, legacyOffset: false, position: 30,
  })).toBe(0);
});

test('on-demand HLS keeps the path origin and the legacy offset', () => {
  expect(nativeOriginSeconds({
    timelineOriginSeconds: 47, live: false, legacyOffset: false, position: 47,
  })).toBe(47);
  expect(nativeOriginSeconds({
    legacyOffset: true, live: false, position: 90,
  })).toBe(90);
  expect(nativeOriginSeconds({
    legacyOffset: false, live: false, position: 90,
  })).toBe(0);
});
