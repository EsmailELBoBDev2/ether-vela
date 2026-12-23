/** Focus events can arrive across different guide boundaries. A new owner retires the previous
 * control's paint even when the outgoing native view is detached before delivering blur. */
export function homeFocusOwner<T, Group>() {
  let current: { target: T; group?: Group; clear?: () => void; leave?(): void } | undefined;
  return {
    focus(target: T, clear: () => void, group?: Group, leave?: () => void) {
      const previous = current;
      current = { target, clear, group, leave };
      if (!previous || previous.target === target) return;
      previous.clear?.();
      if (previous.group !== group) previous.leave?.();
    },
    /** False for a control this owner does not hold: one focused before Home came on show clears itself. */
    blur(target: T): boolean {
      if (current?.target !== target) return false;
      const clear = current.clear;
      current.clear = undefined;
      clear?.();
      return true;
    },
  };
}

/** Keep the highest-priority destination mounted while controls in other slots turn over. */
export function preferredFocusDestination<T>(report: (target: T | undefined) => void) {
  const targets = new Map<T, number>();
  const update = () => {
    let target: T | undefined;
    let priority = -Infinity;
    for (const [candidate, rank] of targets) {
      if (rank <= priority) continue;
      target = candidate;
      priority = rank;
    }
    report(target);
  };
  return (target: T, priority: number) => {
    targets.set(target, priority);
    update();
    return () => {
      targets.delete(target);
      update();
    };
  };
}
