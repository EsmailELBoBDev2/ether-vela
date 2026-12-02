import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { summarizeLatency, summarizeMonotonicLatency } from "./metrics.mjs";

const [, , runDirectory, annotationsFile] = process.argv;
if (!runDirectory || !annotationsFile) {
  throw new Error("Usage: bun summarize.mjs <run directory> <calibrated annotations.json>");
}
const presses = JSON.parse(await readFile(join(runDirectory, "presses.json"), "utf8"));
const { visiblePtsSeconds, deviceMsAtVideoZero, calibration, visibleMonotonicNs } = JSON.parse(await readFile(annotationsFile, "utf8"));
let result;
if (visibleMonotonicNs !== undefined) {
  if (!Array.isArray(visibleMonotonicNs) || visibleMonotonicNs.some((ns) => ns !== null && (!Number.isSafeInteger(ns) || ns < 0))) {
    throw new Error("Use integer monotonic nanoseconds from the overlay, or null for a missing transition");
  }
  result = summarizeMonotonicLatency(presses, visibleMonotonicNs.map((ns) => ns === null ? null : ns / 1e6));
} else {
  if (typeof calibration !== "string" || !calibration.trim()) {
    throw new Error("Document how the HDMI and device clocks were aligned");
  }
  result = summarizeLatency(presses, visiblePtsSeconds, deviceMsAtVideoZero);
}
console.log(JSON.stringify(result, null, 2));
