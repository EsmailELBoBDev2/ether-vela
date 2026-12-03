import { expect, test } from "bun:test";
import { hdmiVideoZero, summarizeHdmiLatency, summarizeHdmiSettle, summarizeAndroidCounters, parsePresses, summarizeLatency, summarizeMonotonicLatency, summarizeNativeKeys } from "../scripts/navigation-bench/metrics.mjs";

test("rejects host-paced fallback timestamps", () => {
  expect(() => parsePresses("    0 right dev_uptime~1020 host=300.0200", 1)).toThrow();
});

test("preserves actual input timestamps instead of nominal pacing", () => {
  const presses = parsePresses([
    "    0 right dev_down=1020.100 dev_up=1050.200 host=300.0200",
    "    1 right dev_down=1172.000 dev_up=1202.500 host=300.1700",
  ].join("\n"), 2);
  expect(presses.map(({ downMs }) => downMs)).toEqual([1020.1, 1172]);
});

test("reports unmatched presses and uses the observed frame timestamps for percentiles", () => {
  const presses = [1020, 1170, 1320].map((downMs) => ({ downMs }));
  expect(summarizeLatency(presses, [0.05, null, 0.45], 1000)).toEqual({
    matched: 2,
    unmatched: 1,
    p50Ms: 30,
    p95Ms: 130,
  });
  expect(() => summarizeLatency(presses, [0.05, null, 0.3], 1000)).toThrow();
  expect(() => summarizeLatency(presses, [0.05, null, 0.45])).toThrow();
});

test("scores an on-device overlay using the key-down clock directly", () => {
  const presses = [123400, 123550].map((downMs) => ({ downMs }));
  expect(summarizeMonotonicLatency(presses, [123447, 123631])).toEqual({
    matched: 2, unmatched: 0, p50Ms: 47, p95Ms: 81,
  });
  expect(() => summarizeMonotonicLatency(presses, [123399, null])).toThrow();
});

test("carries clock uncertainty through the HDMI latency percentiles", () => {
  const trace = [
    "demuxer+ffmpeg -> ist_index:0:0 type:video pkt_pts:0 off:-40000000 off_time:-40",
    "demuxer+ffmpeg -> ist_index:1:0 type:audio pkt_pts:0 off:-200000000 off_time:-200",
    "demuxer+ffmpeg -> ist_index:0:0 type:video pkt_pts:16667 off:-40000000 off_time:-40",
  ].join("\n");
  const samples = [
    { offsetLowNs: 38_970_000_000, offsetHighNs: 39_000_000_000 },
    { offsetLowNs: 38_980_000_000, offsetHighNs: 39_010_000_000 },
  ];
  const range = hdmiVideoZero(trace, samples);
  expect(range).toEqual([1000, 1020]);
  expect(summarizeHdmiLatency([{ downMs: 1020 }, { downMs: 1170 }], [0.05, 0.3], range)).toEqual({
    matched: 2, unmatched: 0, p50BoundsMs: [30, 50], p95BoundsMs: [130, 150],
  });
  expect(() => hdmiVideoZero(trace, [...samples, { offsetLowNs: 1, offsetHighNs: 2 }])).toThrow();
  expect(() => hdmiVideoZero("no camera clock", samples)).toThrow();
});

test("measures a hold's visible settle against key-up with the calibrated clock interval", () => {
  const press = { downMs: 1020, upMs: 3020 };
  expect(summarizeHdmiSettle([press], 2.09, [1000, 1020])).toEqual({
    releaseToSettleBoundsMs: [70, 90],
  });
  expect(summarizeHdmiSettle([press], 2.0, [1010, 1030])).toEqual({
    releaseToSettleBoundsMs: [-10, 10],
  });
  expect(summarizeHdmiSettle([press, { downMs: 3200, upMs: 3230 }], 2.4, [1000, 1020])).toEqual({
    releaseToSettleBoundsMs: [170, 190],
  });
  expect(() => summarizeHdmiSettle([press], 0.01, [990, 1000])).toThrow();
});

test("counts Android auto-repeats from dispatch, separate from lab presses", () => {
  const input = [
    "I VelaNavigation: key=down action=0 repeat=0 event=1023 down=1023",
    "I VelaNavigation: key=down action=0 repeat=1 event=1523 down=1023",
    "I VelaNavigation: key=down action=0 repeat=2 event=1573 down=1023",
    "I VelaNavigation: key=down action=1 repeat=0 event=3021 down=1023",
  ].join("\n");
  expect(summarizeNativeKeys(input, [{ key: "down", downMs: 1020, upMs: 3020 }])).toEqual({
    keyDowns: 3, repeats: 2, releases: 1,
  });
  expect(() => summarizeNativeKeys(input, [{ key: "down", downMs: 1020, upMs: 2030 }])).toThrow();
  expect(() => summarizeNativeKeys(input.slice(0, input.lastIndexOf("\n")), [{ key: "down", downMs: 1020, upMs: 3020 }])).toThrow();
});

test("scores cumulative HWUI counters only across the same process epoch", () => {
  const before = "Stats since: 100ns\nTotal frames rendered: 6\nJanky frames: 2 (33%)\nNumber Missed Vsync: 1";
  const after = "Stats since: 100ns\nTotal frames rendered: 9\nJanky frames: 4 (44%)\nNumber Missed Vsync: 3";
  expect(summarizeAndroidCounters(before, after)).toEqual({
    renderedFrames: 3, jankyFrames: 2, missedVsync: 2, missedFrameDeadlines: null,
  });
  expect(summarizeAndroidCounters(before, after.replace("100ns", "101ns"))).toBeNull();
});
