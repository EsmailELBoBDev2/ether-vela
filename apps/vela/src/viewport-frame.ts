const FRAME_FALLBACK_MS = 100;

/** Publish the first change immediately, then coalesce changes until the next frame. */
export function frameCoalescer<T>(
  schedule: (callback: () => void) => number,
  cancel: (handle: number) => void,
  publish: (value: T) => void,
) {
  let pending: { value: T } | undefined;
  let stop: (() => void) | undefined;

  function offer(value: T) {
    if (stop) {
      pending = { value };
      return;
    }

    const advance = () => {
      if (stop !== cancelWait) return;
      cancelWait();
      const latest = pending;
      pending = undefined;
      if (latest) offer(latest.value);
    };
    const handle = schedule(advance);
    // Background tabs and some headless surfaces can defer animation frames.
    const timeout = setTimeout(advance, FRAME_FALLBACK_MS);
    function cancelWait() {
      stop = undefined;
      cancel(handle);
      clearTimeout(timeout);
    }
    stop = cancelWait;
    publish(value);
  }

  return {
    offer,
    dispose() {
      pending = undefined;
      stop?.();
    },
  };
}
