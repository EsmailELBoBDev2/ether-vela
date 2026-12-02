import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { parsePresses } from "./metrics.mjs";

const { values: args } = parseArgs({
  options: {
    device: { type: "string" },
    app: { type: "string" },
    owner: { type: "string" },
    screen: { type: "string" },
    out: { type: "string" },
    key: { type: "string" },
    repeat: { type: "string", default: "20" },
    interval: { type: "string", default: "150" },
    hold: { type: "string", default: "30" },
    seconds: { type: "string", default: "16" },
    source: { type: "string", default: "hdmi" },
    "lead-ms": { type: "string", default: "4500" },
  },
});
if (!args.device || !/^[\w.]+$/.test(args.app ?? "") || !args.owner || !args.screen ||
    !args.out || !["up", "down", "left", "right", "ok", "back"].includes(args.key)) {
  throw new Error("Required: --device --app --owner --screen --out --key");
}
const repeat = Number(args.repeat);
const interval = Number(args.interval);
const hold = Number(args.hold);
const seconds = Number(args.seconds);
const maxSeconds = args.source === "device-monotonic" ? 100 : 120;
const leadMs = Number(args["lead-ms"]);
if (!["hdmi", "device-monotonic"].includes(args.source)) {
  throw new Error("Capture source must be hdmi or device-monotonic");
}
if (![repeat, interval, hold, seconds, leadMs].every(Number.isInteger) ||
    repeat < 1 || repeat > 200 || interval < 10 || hold < 1 || hold > interval ||
    seconds < 1 || seconds > maxSeconds || leadMs < 0 || leadMs + repeat * interval >= seconds * 1000) {
  throw new Error("Invalid timing or input train does not fit inside the recording");
}

const endpoint = process.env.VELA_LAB_MCP ?? "https://homeserver.tailea5249.ts.net:8443/mcp";
const version = "2025-03-26";
let session;
async function request(method, params, notification = false) {
  const id = crypto.randomUUID();
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": version,
      ...(session && { "Mcp-Session-Id": session }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", method, params, ...(!notification && { id }) }),
    signal: AbortSignal.timeout((seconds + 120) * 1000),
  });
  if (!response.ok) throw new Error(`${method}: HTTP ${response.status}`);
  session ??= response.headers.get("Mcp-Session-Id");
  if (notification) return;
  const body = await response.text();
  const messages = response.headers.get("content-type")?.includes("text/event-stream")
    ? body.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => JSON.parse(line.slice(5)))
    : [JSON.parse(body)];
  const message = messages.find((item) => item.id === id);
  if (message?.result) return message.result;
  throw new Error(message?.error?.message ?? `Missing MCP response for ${method}`);
}

async function saveTool(label, name, options = {}) {
  const result = await request("tools/call", {
    name,
    arguments: { device: args.device, ...options },
  });
  const output = result.content.filter((part) => part.type === "text").map((part) => part.text).join("\n");
  await writeFile(join(args.out, `${label}.txt`), output + "\n");
  const images = result.content.filter((part) => part.type === "image");
  await Promise.all(images.map((part, index) =>
    writeFile(join(args.out, `${label}-${index}.jpg`), Buffer.from(part.data, "base64"))
  ));
  if (result.isError || (name === "shell" && !/\[exit 0\]\s*$/.test(output))) {
    throw new Error(output);
  }
  return output;
}

async function recordMonotonic() {
  const remotePath = `/data/local/tmp/vela-nav-${crypto.randomUUID()}.mp4`;
  try {
    await saveTool("screenrecord", "shell", {
      owner: args.owner,
      command: `screenrecord --show-frame-time --monotonic-time --size 1280x720 --time-limit ${seconds} ${remotePath}`,
      timeout: seconds + 20,
    });
    return await saveTool("capture", "pull", { remote_path: remotePath });
  } finally {
    await saveTool("capture-cleanup", "shell", { owner: args.owner, command: `unlink ${remotePath} 2>/dev/null || test ! -e ${remotePath}` });
  }
}

await mkdir(args.out);
await writeFile(join(args.out, "run.json"), JSON.stringify(args, null, 2) + "\n");
await request("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "vela-navigation-bench", version: "1" } });
await request("notifications/initialized", {}, true);
const focus = { source: "device", include_focus: true };
const gfx = { owner: args.owner, command: `dumpsys gfxinfo ${args.app} framestats` };
await saveTool("before", "screenshot", focus);
await saveTool("gfx-before", "shell", gfx);
const capture = args.source === "device-monotonic"
  ? recordMonotonic()
  : saveTool("capture", "record", { owner: args.owner, source: "hdmi", frame_stats: true, seconds });
const input = Bun.sleep(leadMs).then(async () => {
  const output = await saveTool("input", "press", {
    owner: args.owner,
    via: "evdev",
    keys: [args.key],
    repeat,
    interval_ms: interval,
    hold_ms: hold,
  });
  await saveTool("gfx-at-input-end", "shell", gfx);
  return output;
});
const results = await Promise.allSettled([capture, input]);
await saveTool("gfx-after", "shell", gfx);
await saveTool("after", "screenshot", focus);
const errors = results.filter((result) => result.status === "rejected").map((result) => result.reason);
if (errors.length) throw new AggregateError(errors, errors.map((error) => error.message).join("\n"));
const presses = parsePresses(results[1].value, repeat);
await writeFile(join(args.out, "presses.json"), JSON.stringify(presses, null, 2) + "\n");
console.log(results[0].value);
