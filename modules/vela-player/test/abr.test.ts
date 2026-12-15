import { expect, test } from 'bun:test';
import { BandwidthEstimator, SegmentBodyTransfer } from '../web/engine/abr';

test('VOD segment bandwidth uses positive body reads after an encoder hold', () => {
  const body = new SegmentBodyTransfer();
  body.read(0, 0);
  body.read(32_000, 8_000);
  body.read(32_000, 8_040);
  body.read(0, 8_500);
  const bandwidth = new BandwidthEstimator();
  bandwidth.sampleSegment(body, 8_500, false);
  expect(bandwidth.bps).toBe(12_800_000);
});

test('VOD bandwidth excludes tiny, single-read, sub-millisecond and cached responses', () => {
  const bandwidth = new BandwidthEstimator();
  for (const [chunkBytes, durationMs, cached] of [
    [500, 40, false],
    [32_000, 0, false],
    [32_000, 0.5, false],
    [32_000, 40, true],
  ] as const) {
    const body = new SegmentBodyTransfer();
    body.read(chunkBytes, 100);
    if (durationMs) body.read(chunkBytes, 100 + durationMs);
    bandwidth.sampleSegment(body, 200, cached);
    expect(bandwidth.bps).toBeNull();
  }
});
