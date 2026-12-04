/** One visibility subscription. A new subscription starts outside and needs a fresh measurement,
 * even if the same element was in range for the previous subscription. */
export function visibilityChanges(change: (visible: boolean) => void) {
  let inside = false;
  let stopped = false;
  return {
    measure(visible: boolean) {
      if (stopped || visible === inside) return;
      inside = visible;
      change(visible);
    },
    stop() {
      stopped = true;
      change(false);
    },
  };
}
