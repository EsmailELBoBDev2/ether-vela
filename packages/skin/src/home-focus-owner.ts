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
    blur(target: T) {
      if (current?.target !== target) return;
      const clear = current.clear;
      current.clear = undefined;
      clear?.();
    },
  };
}
