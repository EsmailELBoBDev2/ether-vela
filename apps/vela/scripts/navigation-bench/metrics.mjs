const pressLine = /^\s*(\d+)\s+([\w-]+)\s+dev_down=([\d.]+)\s+dev_up=([\d.]+)/gm;

export function parsePresses(output, expectedCount) {
  const presses = Array.from(output.matchAll(pressLine), ([, index, key, down, up]) => ({
    index: Number(index),
    key,
    downMs: Number(down),
    upMs: Number(up),
  }));
  if (presses.length !== expectedCount || presses.some((press, index) =>
    press.index !== index || press.upMs < press.downMs ||
    (index > 0 && press.downMs <= presses[index - 1].downMs)
  )) {
    throw new Error("Missing or invalid device-clock key-down timestamps");
  }
  return presses;
}

// FFmpeg reports the offset it applied to the V4L2 monotonic timestamps in microseconds.
export function hdmiVideoZero(ffmpegTrace, clockSamples) {
  const offsets = [...new Set(Array.from(ffmpegTrace.matchAll(
    /demuxer\+ffmpeg ->[^\n]*type:video[^\n]* off:(-?\d+)/g,
  ), ([, offset]) => Number(offset)))];
  if (offsets.length !== 1 || !Number.isSafeInteger(offsets[0]) || offsets[0] >= 0) {
    throw new Error("Expected a single FFmpeg HDMI video clock offset");
  }
  if (!clockSamples.length || clockSamples.some(({ offsetLowNs, offsetHighNs }) =>
    !Number.isSafeInteger(offsetLowNs) || !Number.isSafeInteger(offsetHighNs) || offsetLowNs > offsetHighNs
  )) {
    throw new Error("Expected device-to-host monotonic clock brackets");
  }
  const low = Math.max(...clockSamples.map(({ offsetLowNs }) => offsetLowNs)) / 1e6;
  const high = Math.min(...clockSamples.map(({ offsetHighNs }) => offsetHighNs)) / 1e6;
  if (low > high) throw new Error("Device-to-host clock samples do not overlap");
  const hostMsAtVideoZero = -offsets[0] / 1000;
  return [hostMsAtVideoZero - high, hostMsAtVideoZero - low];
}

export function summarizeHdmiLatency(presses, visiblePtsSeconds, range) {
  const [earliest, latest] = range;
  const low = summarizeLatency(presses, visiblePtsSeconds, earliest);
  const high = summarizeLatency(presses, visiblePtsSeconds, latest);
  return {
    matched: low.matched,
    unmatched: low.unmatched,
    p50BoundsMs: low.p50Ms === null ? null : [low.p50Ms, high.p50Ms],
    p95BoundsMs: low.p95Ms === null ? null : [low.p95Ms, high.p95Ms],
  };
}

// Negative bounds mean the last visible movement may have settled before key-up.
export function summarizeHdmiSettle(presses, settledPtsSeconds, range) {
  const last = presses.at(-1);
  const [earliest, latest] = range;
  if (!last || !Number.isFinite(last.downMs) || !Number.isFinite(last.upMs) || last.upMs <= last.downMs ||
      !Number.isFinite(settledPtsSeconds) || settledPtsSeconds < 0 ||
      !Number.isFinite(earliest) || !Number.isFinite(latest) || latest < earliest) {
    throw new Error("Provide calibrated input and a final settled frame");
  }
  const offset = settledPtsSeconds * 1000 - last.upMs;
  if (latest + offset < last.downMs - last.upMs) throw new Error("Final focus predates the last press");
  return { releaseToSettleBoundsMs: [earliest + offset, latest + offset] };
}

const nativeKeyLine = /key=(up|down|left|right) action=([01]) repeat=(\d+) event=(\d+) down=(\d+)/g;

// Group actual dispatches by Android's initial downTime. Keep both counts so a held key's
// destination can be checked against delivered repeats, and a tap train against delivered taps.
export function summarizeNativeKeys(text, presses) {
  const keys = Array.from(text.matchAll(nativeKeyLine), ([, key, action, repeat, event, down]) => ({
    key, action: Number(action), repeat: Number(repeat), event: Number(event), down: Number(down),
  }));
  const pending = keys.filter(key => presses.some(press => key.key === press.key &&
    Math.abs(key.down - press.downMs) <= 70));
  let keyDowns = 0;
  let repeats = 0;
  for (const press of presses) {
    const matched = pending.filter(key => key.key === press.key && Math.abs(key.down - press.downMs) <= 70);
    const first = matched[0];
    const last = matched.at(-1);
    const downEvents = matched.slice(0, -1);
    if (!first || first.action !== 0 || first.repeat !== 0 || last.down !== first.down || last.action !== 1 || Math.abs(last.event - press.upMs) > 100 ||
        downEvents.some((key, i) => key.down !== first.down || key.action !== 0 ||
          (i > 0 && (key.repeat <= downEvents[i - 1].repeat || key.event < downEvents[i - 1].event)))) {
      throw new Error("Missing or ambiguous Android dispatches in the lab input window");
    }
    keyDowns += downEvents.length;
    repeats += downEvents.length - 1;
  }
  return { keyDowns, repeats, releases: presses.length };
}

// Frame annotations are indexed by input, with null for a press without a visible transition.
export function summarizeLatency(presses, visiblePtsSeconds, deviceMsAtVideoZero) {
  if (!Number.isFinite(deviceMsAtVideoZero) || presses.length !== visiblePtsSeconds.length) {
    throw new Error("Provide a calibrated video origin on the device clock and one annotation per press");
  }
  return summarizeMonotonicLatency(presses, visiblePtsSeconds.map((pts) =>
    pts === null ? null : pts < 0 || !Number.isFinite(pts) ? NaN : deviceMsAtVideoZero + pts * 1000
  ));
}

// The screenrecord overlay is Android CLOCK_MONOTONIC, the same timebase as lab key-downs.
export function summarizeMonotonicLatency(presses, visibleDeviceMs) {
  if (presses.length !== visibleDeviceMs.length) {
    throw new Error("Provide one visible frame annotation per press");
  }
  let previousFrame = -Infinity;
  const latencies = [];
  for (const [index, frame] of visibleDeviceMs.entries()) {
    if (frame === null) continue;
    const latency = frame - presses[index].downMs;
    if (!Number.isFinite(latency) || frame <= previousFrame || latency < 0) {
      throw new Error(`Invalid visible frame for press ${index}`);
    }
    previousFrame = frame;
    latencies.push(latency);
  }
  latencies.sort((a, b) => a - b);
  const percentile = (q) => latencies[Math.ceil(latencies.length * q) - 1] ?? null;
  return {
    matched: latencies.length,
    unmatched: presses.length - latencies.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
  };
}

// HWUI process counters are cumulative. A restarted or reset process has a different epoch.
export function summarizeAndroidCounters(before, after) {
  const epoch = (text) => /^\s*Stats since:\s*(\d+)ns/m.exec(text)?.[1];
  if (!epoch(before) || epoch(before) !== epoch(after)) return null;
  const delta = (pattern) => {
    const start = Number(pattern.exec(before)?.[1]);
    const end = Number(pattern.exec(after)?.[1]);
    return Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start ? end - start : null;
  };
  return {
    renderedFrames: delta(/^\s*Total frames rendered:\s*(\d+)/m),
    jankyFrames: delta(/^\s*Janky frames:\s*(\d+)/m),
    missedVsync: delta(/^\s*Number Missed Vsync:\s*(\d+)/m),
    missedFrameDeadlines: delta(/^\s*Number Frame deadline missed:\s*(\d+)/m),
  };
}
