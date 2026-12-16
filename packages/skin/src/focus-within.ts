/** Each focused control holds a registration until blur or unmount. A late blur
 * from the previous sibling must not close the container around the new one. */
export function focusWithinTracker(change: (inside: boolean) => void, parent?: () => () => void) {
  let count = 0;
  return () => {
    const leaveParent = parent?.();
    if (++count === 1) change(true);
    return () => {
      leaveParent?.();
      if (--count === 0) change(false);
    };
  };
}
