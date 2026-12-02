import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { summarizeLatency } from "./metrics.mjs";

const [, , runDirectory, annotationsFile] = process.argv;
if (!runDirectory || !annotationsFile) {
  throw new Error("Usage: bun summarize.mjs <run directory> <calibrated annotations.json>");
}
const presses = JSON.parse(await readFile(join(runDirectory, "presses.json"), "utf8"));
const { visiblePtsSeconds, deviceMsAtVideoZero, calibration } = JSON.parse(await readFile(annotationsFile, "utf8"));
if (typeof calibration !== "string" || !calibration.trim()) {
  throw new Error("Document how the HDMI and device clocks were aligned");
}
console.log(JSON.stringify(summarizeLatency(presses, visiblePtsSeconds, deviceMsAtVideoZero), null, 2));
