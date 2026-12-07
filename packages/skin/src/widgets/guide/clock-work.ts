type Scheduling = {
  now(): number;
  set(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
  clear(timer: ReturnType<typeof setTimeout> | undefined): void;
  idle?(callback: () => void): () => void;
};

// Keep a full clock projection off a paced train as well as an OS key hold.
const QUIET_MS = 1400;

export function guideClockWork(timing: Scheduling, project: () => void) {
  let quietAt = 0;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancelIdle: (() => void) | undefined;
  const stop = () => {
    timing.clear(timer);
    timer = undefined;
    cancelIdle?.();
    cancelIdle = undefined;
  };
  const run = () => {
    cancelIdle = undefined;
    if (!pending) return;
    if (timing.now() < quietAt) return schedule();
    pending = false;
    project();
  };
  const schedule = () => {
    stop();
    const wait = quietAt - timing.now();
    if (wait > 0) timer = timing.set(schedule, wait);
    else if (timing.idle) cancelIdle = timing.idle(run);
    else run();
  };
  return {
    input() {
      quietAt = timing.now() + QUIET_MS;
      if (pending) schedule();
    },
    request() {
      pending = true;
      schedule();
    },
    clear() {
      pending = false;
      quietAt = 0;
      stop();
    },
  };
}
