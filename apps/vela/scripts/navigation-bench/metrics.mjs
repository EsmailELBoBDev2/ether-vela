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
