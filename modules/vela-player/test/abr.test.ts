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
  abr.expensive = true;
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
  abr.loadedVod(ladder[0], 1.5);
  abr.loadedVod(ladder[0], 2);
  expect(abr.chooseVod(ladder, ladder[0], 2, bandwidth.vod(2200), 0, 2200)).toBe(ladder[0]);
  expect(abr.chooseVod(ladder, ladder[0], 3.5, bandwidth.vod(2200), 0, 2200)).toBe(ladder[2]);
  abr.loadedVod(ladder[2], 3);
  abr.loadedVod(ladder[0], 1.5);
  abr.loadedVod(ladder[0], 2);
  expect(abr.chooseVod(ladder, ladder[0], 2, bandwidth.vod(2200), 0, 2200)).toBe(ladder[2]);
  sample(4e6, 3300);
  expect(abr.chooseVod(ladder, ladder[1], 10, bandwidth.vod(3300), 0, 3300)).toBe(ladder[1]);
  sample(4e6, 13000);
  abr.loadedVod(ladder[0], 14);
  abr.loadedVod(ladder[0], 15);
  expect(abr.chooseVod(ladder, ladder[0], 15, bandwidth.vod(13000), 0, 13000)).toBe(ladder[1]);
  abr.holdAfterStall(13_001);
  expect(abr.chooseVod(ladder, ladder[0], 15, bandwidth.vod(13001), 0, 13001)).toBe(ladder[0]);
});

test('a transcode holds on a flat buffer or a small same-height bandwidth dip', () => {
  const abr = new AdaptiveBitrate();
  abr.expensive = true;
  const lower = { id: '1080-low', url: '/low', mime: 'video/mp4', height: 1080, bandwidth: 4.8e6 };
  const current = { ...lower, id: '1080-high', bandwidth: 6e6 };
  const higher = { ...lower, id: '4k', height: 2160, bandwidth: 12e6 };
  const ladder = [lower, current, higher];
  abr.loadedVod(current, 5.0);
  abr.loadedVod(current, 5.1);
  expect(abr.chooseVod(ladder, current, 5.1, { confirmed: 60e6, fast: 20e6, sustained: 0, downgrade: 39e6 }, 0, 1000)).toBe(current);
  expect(abr.chooseVod(ladder, current, 2, { confirmed: 8e6, fast: 3e6, sustained: 0, downgrade: 5.2e6 }, 0, 1000)).toBe(current);
});
