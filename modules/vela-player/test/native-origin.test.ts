// The native element's timeline starts at the playlist's first segment, while
// plan positions are on the media-timestamp axis. Ether's live HLS path carries
// timelineOriginSeconds 0 (the broadcast encoder's base), so a live native seek
// must be mapped through the plan's window start, not that origin.
import { expect, test } from 'bun:test';
import { nativeOriginSeconds } from '../web/engine/host/position';

test('a live native seek maps through the window start, not Ether\u2019s encoder origin', () => {
  // Ether on a full, sliding window: origin 0, first segment at 3600 on the
  // media axis, seek target 60 behind an edge at 3960.
  const origin = nativeOriginSeconds({
    timelineOriginSeconds: 0, live: true, liveWindowStart: 3600, legacyOffset: false, position: 3900,
  });
  expect(origin).toBe(3600);
  // The element is asked for the position inside its own window-relative timeline.
  expect(3900 - origin).toBe(300);
});

test('live without a published window falls back to the path origin', () => {
  expect(nativeOriginSeconds({
    timelineOriginSeconds: 0, live: true, liveWindowStart: undefined, legacyOffset: false, position: 30,
  })).toBe(0);
  expect(nativeOriginSeconds({
    timelineOriginSeconds: undefined, live: true, liveWindowStart: 120, legacyOffset: false, position: 30,
  })).toBe(120);
});

test('on-demand HLS keeps the path origin and the legacy offset', () => {
  expect(nativeOriginSeconds({
    timelineOriginSeconds: 47, live: false, liveWindowStart: undefined, legacyOffset: false, position: 47,
  })).toBe(47);
  expect(nativeOriginSeconds({
    timelineOriginSeconds: undefined, live: false, liveWindowStart: undefined, legacyOffset: true, position: 90,
  })).toBe(90);
  expect(nativeOriginSeconds({
    timelineOriginSeconds: undefined, live: false, liveWindowStart: undefined, legacyOffset: false, position: 90,
  })).toBe(0);
});
