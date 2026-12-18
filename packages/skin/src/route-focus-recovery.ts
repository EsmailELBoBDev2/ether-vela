type Schedule = (delay: number, check: () => void) => () => void;

/** Check after mount and again after an outgoing scene has left the native hierarchy. */
export function checkRouteFocusOnEntry(active: boolean, transitionMs: number, schedule: Schedule, check: () => void) {
  if (!active) return;
  const cancelFirst = schedule(0, check);
  const cancelSettled = transitionMs > 0 ? schedule(transitionMs, check) : undefined;
  return () => {
    cancelFirst();
    cancelSettled?.();
  };
}
