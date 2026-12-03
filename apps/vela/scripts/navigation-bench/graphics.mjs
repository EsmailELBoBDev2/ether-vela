import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { summarizeAndroidCounters } from "./metrics.mjs";
import { parseFramestats } from "../../../../tools/perf/tv-nav-analysis.ts";

const [, , runDirectory, rawBudget = "16.67"] = process.argv;
const budgetMs = Number(rawBudget);
if (!runDirectory || !Number.isFinite(budgetMs) || budgetMs <= 0) {
  throw new Error("Usage: bun graphics.mjs <run directory> [frame budget in ms]");
}
const read = (name) => readFile(join(runDirectory, name), "utf8");
const [run, presses, before, immediate, after] = await Promise.all([
  read("run.json").then(JSON.parse),
  read("presses.json").then(JSON.parse),
  read("gfx-before.txt"),
  read("gfx-at-input-end.txt"),
  read("gfx-after.txt"),
]);
const frames = parseFramestats(immediate + "\n" + after);
const startNs = presses[0].downMs * 1e6;
const endNs = (presses.at(-1).downMs + Number(run.interval)) * 1e6;
const inWindow = frames.filter((frame) => frame.ts >= startNs && frame.ts < endNs);
const describeFrames = (observed) => ({
  framesObserved: observed.length,
  framesOverBudget: observed.length ? observed.filter((frame) => frame.dur > budgetMs * 1e6).length : null,
  largestFrameMs: observed.length ? Math.max(...observed.map((frame) => frame.dur)) / 1e6 : null,
});
const isolated = Number(run.interval) >= 500 && presses.every((press) => press.upMs - press.downMs <= 60);
const perPress = isolated ? presses.map((press, index) => {
  const windowStartNs = press.downMs * 1e6;
  const nextPressNs = (presses[index + 1]?.downMs ?? press.downMs + Number(run.interval)) * 1e6;
  return { press: press.index, ...describeFrames(inWindow.filter((frame) => frame.ts >= windowStartNs && frame.ts < nextPressNs)) };
}) : undefined;
console.log(JSON.stringify({
  budgetMs,
  ...describeFrames(inWindow),
  countersThroughInput: summarizeAndroidCounters(before, immediate),
  countersThroughCapture: summarizeAndroidCounters(before, after),
  perPress,
}, null, 2));
