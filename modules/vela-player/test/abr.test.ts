import { expect, test } from 'bun:test';
import { AdaptiveBitrate, BandwidthEstimator, SegmentBodyTransfer } from '../web/engine/abr';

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

test('adaptive VOD jumps on two strong body samples and waits on marginal evidence', () => {
  const abr = new AdaptiveBitrate();
  const ladder = [0.4e6, 2e6, 5e6, 18e6].map((bandwidth, index) =>
    ({ id: String(index), mime: 'video/mp4', url: '/test', bandwidth }));
  const bandwidth = new BandwidthEstimator();
  const sample = (rate: number, at: number) => {
    const body = new SegmentBodyTransfer();
    body.read(32_000, 0);
    body.read(32_000, 512_000_000 / rate);
    bandwidth.sampleSegment(body, 2200, false, at);
  };
  sample(15e6, 1000);
  expect(abr.chooseVod(ladder, ladder[0], 2, bandwidth.vod(1000), 0, 1000)).toBe(ladder[0]);
  sample(16e6, 2200);
  expect(abr.chooseVod(ladder, ladder[0], 2, bandwidth.vod(2200), 0, 2200)).toBe(ladder[2]);
  sample(4e6, 3300);
  expect(abr.chooseVod(ladder, ladder[1], 10, bandwidth.vod(3300), 0, 3300)).toBe(ladder[1]);
  sample(4e6, 13000);
  expect(abr.chooseVod(ladder, ladder[0], 15, bandwidth.vod(13000), 0, 13000)).toBe(ladder[1]);
  abr.holdAfterStall(13_001);
  expect(abr.chooseVod(ladder, ladder[0], 15, bandwidth.vod(13001), 0, 13001)).toBe(ladder[0]);
});
