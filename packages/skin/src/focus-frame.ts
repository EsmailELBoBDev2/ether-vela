/** Publish only the latest focus intent before the next frame. */
export function latestFocusFrame<T>(schedule: (run: () => void) => void, present: (target: T) => void) {
  let queued = false;
  let latest: { target: T } | undefined;
  return {
    request(target: T) {
      latest = { target };
      if (queued) return;
      queued = true;
      schedule(() => {
        queued = false;
        const next = latest;
        latest = undefined;
        if (next) present(next.target);
      });
    },
    clear() { latest = undefined; },
  };
}

/** Present once after a train of intents. New input replaces the pending presentation. */
export function latestFocusAfterPause<T>(pauseMs: number, present: (target: T) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  return {
    request(target: T) {
      clear();
      timer = setTimeout(() => {
        timer = undefined;
        present(target);
      }, pauseMs);
    },
    clear,
  };
}
