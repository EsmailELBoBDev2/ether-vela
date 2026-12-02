import { expect, test } from "bun:test";
import { parsePresses, summarizeLatency, summarizeMonotonicLatency } from "../scripts/navigation-bench/metrics.mjs";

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
