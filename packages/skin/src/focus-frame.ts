/** Publish only the latest focus intent before the next frame. */
export function latestFocusFrame<T>(schedule: (run: () => void) => void, present: (target: T) => void) {
  let queued = false;
  let latest: { target: T } | undefined;
  const flush = () => {
    const next = latest;
    latest = undefined;
    if (next) present(next.target);
  };
  return {
    request(target: T) {
      latest = { target };
      if (queued) return;
      queued = true;
      schedule(() => {
        queued = false;
        flush();
      });
    },
    flush,
    clear() { latest = undefined; },
  };
}

/** Present once after an input train. A host sequence keeps JS delivery gaps
 * from being mistaken for quiet. Hosts without an input signal use a timer. */
export function latestFocusAfterPause<T>(pauseMs: number, present: (target: T) => void) {
  let pending: { target: T; sequence?: number } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  };
  const settle = (sequence?: number) => {
    if (!pending || pending.sequence !== sequence) return;
    const { target } = pending;
    clear();
    present(target);
  };
  return {
    request(target: T, sequence?: number) {
      clear();
      pending = { target, sequence };
      if (sequence === undefined) timer = setTimeout(settle, pauseMs);
    },
    retag(sequence: number) {
      if (pending?.sequence !== undefined) pending.sequence = sequence;
    },
    quiet(sequence: number) { settle(sequence); },
    clear,
  };
}
