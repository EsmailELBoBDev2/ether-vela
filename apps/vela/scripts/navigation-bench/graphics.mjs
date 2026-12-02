import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseFramestats } from "../../../../tools/perf/tv-nav-analysis.ts";

const [, , runDirectory, rawBudget = "16.67"] = process.argv;
const budgetMs = Number(rawBudget);
if (!runDirectory || !Number.isFinite(budgetMs) || budgetMs <= 0) {
  throw new Error("Usage: bun graphics.mjs <run directory> [frame budget in ms]");
}
const read = (name) => readFile(join(runDirectory, name), "utf8");
const [run, presses, immediate, after] = await Promise.all([
  read("run.json").then(JSON.parse),
  read("presses.json").then(JSON.parse),
  read("gfx-at-input-end.txt"),
  read("gfx-after.txt"),
]);
const frames = parseFramestats(immediate + "\n" + after);
const startNs = presses[0].downMs * 1e6;
const endNs = (presses.at(-1).downMs + Number(run.interval)) * 1e6;
const inWindow = frames.filter((frame) => frame.ts >= startNs && frame.ts < endNs);
console.log(JSON.stringify({
  budgetMs,
  framesObserved: inWindow.length,
  framesOverBudget: inWindow.length ? inWindow.filter((frame) => frame.dur > budgetMs * 1e6).length : null,
  largestFrameMs: inWindow.length ? Math.max(...inWindow.map((frame) => frame.dur)) / 1e6 : null,
}, null, 2));
