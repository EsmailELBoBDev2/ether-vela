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
