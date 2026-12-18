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

test('VOD bandwidth excludes tiny, single-read and cached responses', () => {
  const bandwidth = new BandwidthEstimator();
  for (const [chunkBytes, durationMs, cached] of [
    [500, 40, false],
    [32_000, 0, false],
    [32_000, 40, true],
  ] as const) {
    const body = new SegmentBodyTransfer();
    body.read(chunkBytes, 100);
    if (durationMs) body.read(chunkBytes, 100 + durationMs);
    bandwidth.sampleSegment(body, 200, cached);
    expect(bandwidth.bps).toBeNull();
  }
});

test('the startup estimate keeps a verified fast body across slower encoder-paced segments', () => {
  const bandwidth = new BandwidthEstimator();
  const add = (durationMs: number, atMs: number, chunkBytes = 40_000) => {
    const body = new SegmentBodyTransfer();
    body.read(chunkBytes, 100);
    body.read(chunkBytes, 100 + durationMs);
    bandwidth.sampleSegment(body, 2000, false, atMs);
  };
  add(13, 1000, 18_020);
  expect(bandwidth.vod(1000).latest).toBeGreaterThan(21e6);
  expect(bandwidth.vod(1000).first).toBe(0);
  add(0.5, 2000);
  add(250, 4000);
  expect(bandwidth.vod(5000).first).toBe(416_000_000);
  expect(bandwidth.vod(5000).latest).toBe(2_560_000);
  expect(bandwidth.vod(14_001).first).toBeCloseTo(1_664_000);
});

const vodLadder = [
  { id: '240', height: 240, bandwidth: 0.4e6 },
  { id: '720', height: 720, bandwidth: 2e6 },
  { id: '1080', height: 1080, bandwidth: 5e6 },
  { id: '2160', height: 2160, bandwidth: 8e6, encodeSpeed: 1.1 },
].map(rung => ({ ...rung, mime: 'video/mp4', url: '/test' }));

test('adaptive VOD opens low and chooses the highest usable rung from the first body sample', () => {
  const abr = new AdaptiveBitrate();
  abr.expensive = true;
  const [opening, alternate, target] = vodLadder;
  const bandwidth = new BandwidthEstimator();
  const body = new SegmentBodyTransfer();
  body.read(40_000, 0);
  body.read(40_000, 34);
  bandwidth.sampleSegment(body, 2200, false, 1000);
  expect(abr.openVod([...vodLadder].reverse())).toBe(opening);
  expect(abr.chooseVod(vodLadder, opening, 0.8, bandwidth.vod(1000), 1000)).toBe(target);
  const tooSlow = vodLadder.map(rung => rung === target ? { ...rung, encodeSpeed: 1.1 } : rung);
  expect(abr.chooseVod(tooSlow, opening, 0.8, bandwidth.vod(1000), 1000)).toBe(alternate);
});

test('later upgrades require sustained throughput and eight seconds of buffer', () => {
  const abr = new AdaptiveBitrate();
  const [opening, alternate, target] = vodLadder;
  abr.loadedVod(opening, 1);
  abr.loadedVod(alternate, 4);
  const evidence = { latest: 15e6, first: 9e6, sustained: 6e6, downgrade: 9e6, usefulBodies: 2, legacyUhdBudget: 0 };
  expect(abr.chooseVod(vodLadder, alternate, 7.99, evidence, 1000)).toBe(alternate);
  expect(abr.chooseVod(vodLadder, alternate, 8, { ...evidence, sustained: 0 }, 1000)).toBe(alternate);
  expect(abr.chooseVod(vodLadder, alternate, 8, evidence, 1000)).toBe(target);
  expect(abr.chooseVod(vodLadder, alternate, 1, { ...evidence, latest: 0.9e6 }, 1000)).toBe(opening);
});

test('a transcode holds on a flat buffer or a small same-height bandwidth dip', () => {
  const abr = new AdaptiveBitrate();
  abr.expensive = true;
  const lower = { id: '1080-low', url: '/low', mime: 'video/mp4', height: 1080, bandwidth: 4.8e6 };
  const current = { ...lower, id: '1080-high', bandwidth: 6e6 };
  const higher = { ...lower, id: '4k', height: 2160, bandwidth: 12e6 };
  const ladder = [lower, current, higher];
  abr.loadedVod(lower, 8);
  abr.loadedVod(current, 9);
  abr.loadedVod(current, 9.1);
  const evidence = { latest: 40e6, first: 20e6, sustained: 20e6, downgrade: 20e6, usefulBodies: 2, legacyUhdBudget: 0 };
  expect(abr.chooseVod(ladder, current, 9.1, evidence, 1000)).toBe(current);
  expect(abr.chooseVod(ladder, current, 2, { ...evidence, latest: 8e6, first: 5e6, sustained: 0, downgrade: 5.2e6 }, 1000)).toBe(current);
  abr.loadedVod(lower, 10, 4000, 1200);
  abr.loadedVod(lower, 10, 4000, 1200, true, 1700);
  const capped = { latest: 20e6, first: 13e6, sustained: 13e6, downgrade: 13e6, usefulBodies: 3, legacyUhdBudget: 13e6 };
  expect(abr.chooseVod(ladder, lower, 10, { ...capped, legacyUhdBudget: 0 }, 1000)).toBe(lower);
  expect(abr.chooseVod(ladder, lower, 10, capped, 1000)).toBe(higher);
  expect(abr.chooseVod(ladder, lower, 10, { ...capped, sustained: 8e6 }, 1000)).toBe(lower);
});

test('a slow encoder upgrade retreats one rung and holds despite strong body throughput', () => {
  const abr = new AdaptiveBitrate();
  const [opening, lower, upper] = vodLadder;
  const estimate = { latest: 20e6, first: 13e6, sustained: 13e6, downgrade: 13e6, usefulBodies: 2, legacyUhdBudget: 0 };
  abr.loadedVod(opening, 1);
  abr.loadedVod(upper, 6);
  abr.retreatFromSlowUpgrade(upper);
  expect(abr.chooseVod(vodLadder, upper, 6, estimate, 1000)).toBe(lower);
  expect(abr.chooseVod(vodLadder, lower, 12, estimate, 4000)).toBe(lower);
});

test('a single slow body does not force an encoder switch at low buffer', () => {
  const abr = new AdaptiveBitrate();
  abr.expensive = true;
  const [, lower, upper] = vodLadder;
  const intermittent = { latest: 1e6, first: 9e6, sustained: 0, downgrade: 7e6, usefulBodies: 3, legacyUhdBudget: 0 };
  expect(abr.chooseVod(vodLadder, upper, 2, intermittent, 1000)).toBe(upper);
  expect(abr.chooseVod(vodLadder, upper, 2, { ...intermittent, downgrade: 2.5e6 }, 1000)).toBe(lower);
});

test('an encoder-paced opening rung caps upgrades when the server has no ladder facts', () => {
  const abr = new AdaptiveBitrate();
  abr.expensive = true;
  const [opening, nearby, high] = vodLadder;
  abr.loadedVod(opening, 4, 4000, 1600);
  abr.loadedVod(opening, 7, 4000, 1600);
  const estimate = { latest: 20e6, first: 13e6, sustained: 0, downgrade: 13e6, usefulBodies: 2, legacyUhdBudget: 0 };
  expect(abr.chooseVod(vodLadder, opening, 7, estimate, 1000)).toBe(nearby);
  const knownLadder = vodLadder.map(rung => rung === high ? { ...rung, encodeSpeed: 1.4 } : rung);
  expect(abr.chooseVod(knownLadder, opening, 7, estimate, 1000).id).toBe(high.id);
});

test('paced bodies do not enter the first or same-rendition UHD estimate', () => {
  const estimator = new BandwidthEstimator();
  const add = (rendition: string, at: number, paced: boolean) => {
    const body = new SegmentBodyTransfer();
    body.read(60_000, 0);
    body.read(60_000, 14);
    estimator.sampleSegment(body, 1200, false, at, { rendition, paced });
  };
  add('240', 1000, true);
  expect(estimator.vod(1500).first).toBe(0);
  add('720', 2000, false);
  add('1080', 3000, false);
  add('1080', 4000, false);
  add('1080', 5000, true);
  expect(estimator.vod(5000, '1080').legacyUhdBudget).toBe(0);
  add('1080', 6000, false);
  expect(estimator.vod(6000, '1080').legacyUhdBudget).toBeGreaterThan(29_260_000);
});

test('initial VOD budget is intersected with playable tracks and encoder speed', () => {
  const abr = new AdaptiveBitrate();
  expect(abr.openVod(vodLadder, 10e6).height).toBe(1080);
  expect(abr.openVod(vodLadder.slice(0, 2), 10e6).height).toBe(720);
  expect(abr.openVod(vodLadder, 3e6).height).toBe(720);
  abr.manual = '240';
  expect(abr.openVod(vodLadder, 10e6).height).toBe(240);
});

test('tiny startup cuts cannot force a downgrade or populate history on a high opening rung', () => {
  const estimator = new BandwidthEstimator();
  for (const [half, ms] of [[3142, 6], [5126, 4]]) {
    const body = new SegmentBodyTransfer();
    body.read(half, 0);
    body.read(half, ms);
    estimator.sampleSegment(body, 200, false, half);
  }
  expect(estimator.vod(5200).downgrade).toBe(0);
  expect(estimator.adaptiveBody).toBeUndefined();
});

test('a seeded transcode climbs on unpaced evidence or trials one rung with a healthy buffer', () => {
  const abr = new AdaptiveBitrate();
  abr.expensive = true;
  const estimator = new BandwidthEstimator();
  const low = vodLadder[1], hd = vodLadder[2];
  expect(abr.openVod(vodLadder, low.bandwidth)).toBe(low);
  const body = new SegmentBodyTransfer();
  body.read(80000, 0);
  body.read(80000, 16);
  estimator.sampleSegment(body, 4000, false, 1000, { paced: true });
  expect(estimator.adaptiveBody).toBeUndefined();
  expect(estimator.vod(1000).first).toBe(0);
  expect(abr.chooseVod(vodLadder, low, 4, estimator.vod(1000), 1000)).toBe(low);
  expect(abr.chooseVod(vodLadder, low, 9, estimator.vod(1000), 1000)).toBe(hd);
  estimator.sampleSegment(body, 200, false, 2000, { paced: false });
  expect(estimator.adaptiveBody?.bps).toBe(80e6);
  expect(abr.chooseVod(vodLadder, low, 7, estimator.vod(2000), 2000)).toBe(hd);
  abr.holdAfterStall(2000);
  expect(abr.chooseVod(vodLadder, low, 12, estimator.vod(2000), 2000)).toBe(low);
});

test('a completed range supplies capacity only when explicitly unpaced and uncached', async () => {
  const { probeCompletedSegment } = await import('../web/engine/pipeline');
  const estimator = new BandwidthEstimator();
  const signal = new AbortController().signal;
  for (const [status, marker, cache] of [[200, '0', ''], [206, '1', ''], [206, '', ''], [206, '0', 'hit'], [206, '0', '']] as const) {
    const headers = new Headers({ 'X-Cache': cache });
    if (marker) headers.set('X-Ether-Paced', marker);
    const ranges: (string | null)[] = [];
    await probeCompletedSegment(async (_, init) => {
      ranges.push(new Headers(init?.headers).get('Range'));
      return new Response(new ReadableStream({
        async start(controller) {
          controller.enqueue(new Uint8Array(65536));
          await Bun.sleep(2);
          if (controller.desiredSize !== 0) {
            controller.enqueue(new Uint8Array(65536));
            controller.close();
          }
        },
      }), { status, headers });
    }, '/completed', signal, estimator);
    expect(ranges).toEqual(['bytes=0-524287']);
    expect(!!estimator.adaptiveBody).toBe(status === 206 && marker === '0' && !cache);
  }
});

test.each([
  [208.8, 14.4, 54, 114, 48.2],
  [278.6, 37.8, 47, 133, 136.2],
])('lab.38 Auto climbs at 10s despite presentation drops at %d Mbps', (mbps, buffer, dropped, total, uhdMbps) => {
  const abr = new AdaptiveBitrate();
  const ladder = [720, 1080, 2160].map((height, index) => ({
    id: String(height), height, bandwidth: [7.4e6, 24.2e6, uhdMbps * 1e6][index],
    mime: 'video/mp4', url: '/test', copyRung: height === 2160 && uhdMbps === 136.2, encodeSpeed: 2,
  }));
  const low = abr.openVod(ladder, 7.4e6);
  abr.loadedVod(low, buffer);
  const estimator = new BandwidthEstimator();
  const sample = (rate: number, at: number, paced = false) => {
    const body = new SegmentBodyTransfer();
    body.read(100_000, 0);
    body.read(900_000, 8000 / rate);
    estimator.sampleSegment(body, 1000, false, at, { paced });
  };
  // Model unpaced bodies at the card rates. The capture has no per-read timings.
  sample(mbps, 1000);
  sample(2, 9500, true);
  abr.decoder.observe(videoSample(720, 10, dropped, total), false, 10000);
  const high = abr.chooseVod(ladder, low, buffer, estimator.vod(10000), 10000);
  expect(high.height).toBe(2160);
  abr.loadedVod(high, 23.2);
  for (const [now, rate, ahead, lost, frames] of [
    [30000, 301.8, 23.2, 11, 28], [40000, 309.8, 33.2, 73, 161],
    [90000, 308.5, 31, 432, 890], [100000, 309.2, 35.2, 505, 1023],
  ]) {
    sample(rate, now);
    abr.decoder.observe(videoSample(2160, now / 1000, lost, frames), false, now);
    expect(abr.chooseVod(ladder, high, ahead, estimator.vod(now), now)).toBe(high);
  }
  sample(13, 102000);
  sample(14, 103000);
  expect(abr.chooseVod(ladder, high, 2, estimator.vod(103000), 103000)).toBe(low);
});

function videoSample(videoHeight: number, currentTime: number, droppedVideoFrames: number, totalVideoFrames: number) {
  return {
    videoHeight, currentTime, paused: false, seeking: false, playbackRate: 1,
    getVideoPlaybackQuality: () => ({ droppedVideoFrames, totalVideoFrames, corruptedVideoFrames: 0, creationTime: 0 }),
  };
}

test('clean visible 720p climbs at 10s, sustained UHD drops only cap UHD for a minute', () => {
  const abr = new AdaptiveBitrate();
  const ladder = [720, 1080, 2160].map((height, i) => ({
    id: String(height), height, bandwidth: [7.4e6, 24.2e6, 48.2e6][i],
    url: '/test', mime: 'video/mp4', encodeSpeed: 2, copyRung: false,
  }));
  const [low, hd, uhd] = ladder;
  const estimator = new BandwidthEstimator();
  const choose = (rung: typeof low, second: number) => {
    const body = new SegmentBodyTransfer();
    body.read(750000, 0);
    body.read(750000, 40);
    estimator.sampleSegment(body, 40, false, second * 1000, { paced: false });
    return abr.chooseVod(ladder, rung, 31, estimator.vod(second * 1000), second * 1000);
  };
  abr.loadedVod(low, 14.4);
  // Hidden drops and a large lifetime total must not poison clean playback.
  for (let t = 0; t <= 10; t++) {
    abr.decoder.observe(videoSample(720, t, Math.min(t, 5) * 14, t * 30), t > 5, t * 1000);
  }
  expect(choose(low, 10)).toBe(uhd);
  abr.loadedVod(uhd, 31);
  for (let t = 11; t <= 14; t++) {
    abr.decoder.observe(videoSample(2160, t, 70 + (t - 10) * 4, t * 30), true, t * 1000);
  }
  expect(choose(uhd, 14)).toBe(uhd);
  abr.decoder.observe(videoSample(2160, 15, 90, 450), true, 15000);
  expect(choose(uhd, 15)).toBe(hd);
  abr.loadedVod(hd, 32);
  abr.loadedVod(hd, 34);
  expect(choose(hd, 16)).toBe(hd);
  // With sustained bandwidth and growth, a lower rung may still climb to HD.
  abr.loadedVod(low, 30);
  abr.loadedVod(low, 32);
  expect(choose(low, 23)).toBe(hd);
  abr.loadedVod(hd, 32);
  abr.loadedVod(hd, 34);
  for (const t of [33, 43, 53, 63, 74]) expect(choose(hd, t)).toBe(hd);
  expect(choose(hd, 75)).toBe(uhd);
});

test('hidden, seeking, paused, stopped and stationary windows cannot establish decoder pressure', () => {
  for (const state of ['hidden', 'seeking', 'paused', 'stopped', 'stationary']) {
    const { decoder } = new AdaptiveBitrate();
    for (let t = 0; t <= 8; t++) {
      const sample = videoSample(2160, state === 'stationary' ? 0 : t, t * 14, t * 30);
      sample.seeking = state === 'seeking';
      sample.paused = state === 'paused';
      sample.playbackRate = state === 'stopped' ? 0 : 1;
      decoder.observe(sample, state !== 'hidden', t * 1000);
    }
    expect(decoder.blockedHeight(8000)).toBe(Infinity);
  }
});

test('a stalled copy does not pin a full 240p queue on a fast link', () => {
  const abr = new AdaptiveBitrate();
  abr.expensive = true;
  const [floor, hd, fullHD, uhd] = vodLadder;
  const copy = { ...uhd, copyRung: true, bandwidth: 25e6 };
  const ladder = [floor, hd, fullHD, copy];
  abr.loadedVod(hd, 8);
  abr.loadedVod(copy, 12);
  abr.holdAfterStall(1000, copy);
  abr.loadedVod(floor, 30, 4000, 100);
  abr.loadedVod(floor, 30, 4000, 100, true, 150);
  const estimate = { latest: 400e6, first: 260e6, sustained: 260e6, downgrade: 260e6, usefulBodies: 3, legacyUhdBudget: 0 };
  expect(abr.chooseVod(ladder, floor, 30, estimate, 2000)).toBe(floor);
  expect(abr.chooseVod(ladder, floor, 30, estimate, 8000)).toBe(fullHD);
  expect(abr.chooseVod(ladder, floor, 30, estimate, 31000)).toBe(copy);
});
