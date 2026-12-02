import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { hdmiVideoZero, summarizeHdmiLatency, summarizeHdmiSettle, summarizeLatency, summarizeMonotonicLatency, summarizeNativeKeys } from "./metrics.mjs";

const [, , runDirectory, annotationsFile] = process.argv;
if (!runDirectory || !annotationsFile) {
  throw new Error("Usage: bun summarize.mjs <run directory> <calibrated annotations.json>");
}
const presses = JSON.parse(await readFile(join(runDirectory, "presses.json"), "utf8"));
const { visiblePtsSeconds, deviceMsAtVideoZero, calibration, visibleMonotonicNs, hdmiClock, settledPtsSeconds, nativeKeys } = JSON.parse(await readFile(annotationsFile, "utf8"));
if (settledPtsSeconds !== undefined && (hdmiClock === undefined || visibleMonotonicNs !== undefined)) {
  throw new Error("A release-to-settle annotation requires the recorder-off HDMI clock calibration");
}
let result;
if (visibleMonotonicNs !== undefined) {
  if (!Array.isArray(visibleMonotonicNs) || visibleMonotonicNs.some((ns) => ns !== null && (!Number.isSafeInteger(ns) || ns < 0))) {
    throw new Error("Use integer monotonic nanoseconds from the overlay, or null for a missing transition");
  }
  result = summarizeMonotonicLatency(presses, visibleMonotonicNs.map((ns) => ns === null ? null : ns / 1e6));
} else if (hdmiClock !== undefined) {
  const read = (file) => readFile(join(runDirectory, file), "utf8");
  const [trace, before, after] = await Promise.all([
    read(hdmiClock.trace), read(hdmiClock.before).then(JSON.parse), read(hdmiClock.after).then(JSON.parse),
  ]);
  const range = hdmiVideoZero(trace, [...before, ...after]);
  result = {
    ...(visiblePtsSeconds === undefined ? {} : summarizeHdmiLatency(presses, visiblePtsSeconds, range)),
    deviceMsAtVideoZeroBounds: range,
  };
  if (visiblePtsSeconds === undefined && settledPtsSeconds === undefined) {
    throw new Error("Provide a focus or settle annotation");
  }
  if (settledPtsSeconds !== undefined) {
    if (visiblePtsSeconds?.some(frame => frame !== null && frame > settledPtsSeconds)) {
      throw new Error("Final focus predates a visible focus transition");
    }
    Object.assign(result, summarizeHdmiSettle(presses, settledPtsSeconds, range));
  }
} else {
  if (typeof calibration !== "string" || !calibration.trim()) {
    throw new Error("Document how the HDMI and device clocks were aligned");
  }
  result = summarizeLatency(presses, visiblePtsSeconds, deviceMsAtVideoZero);
}
if (nativeKeys !== undefined) {
  const trace = await readFile(join(runDirectory, nativeKeys), "utf8");
  result.nativeKeys = summarizeNativeKeys(trace, presses);
}
console.log(JSON.stringify(result, null, 2));
