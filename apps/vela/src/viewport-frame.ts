/** Expose the last complete provider sample once per display frame. */
export function frameCoalescer<T>(
  schedule: (callback: () => void) => number,
  cancel: (handle: number) => void,
  publish: (value: T) => void,
) {
  let pending: T;
  let handle: number | undefined;
  return {
    offer(value: T) {
      pending = value;
      if (handle === undefined) handle = schedule(() => {
        handle = undefined;
        publish(pending);
      });
    },
    dispose() {
      if (handle !== undefined) cancel(handle);
      handle = undefined;
    },
  };
}
