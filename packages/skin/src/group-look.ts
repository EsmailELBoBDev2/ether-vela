export const GROUP_HOVER = 1;
export const GROUP_FOCUS = 2;
export const GROUP_INTERACTION = GROUP_HOVER | GROUP_FOCUS;

const looks = [
  { hover: false, focus: false },
  { hover: true, focus: false },
  { hover: false, focus: true },
  { hover: true, focus: true },
] as const;

/** A group publishes interaction without replacing its context provider's value. */
export function groupLookStore() {
  const listeners = new Map<() => void, number>();
  let state = 0;
  return {
    snapshot(mask: number) { return looks[state & mask & GROUP_INTERACTION]!; },
    subscribe(mask: number, listener: () => void) {
      listeners.set(listener, mask);
      return () => { listeners.delete(listener); };
    },
    publish(hover: boolean, focus: boolean) {
      const next = (hover ? GROUP_HOVER : 0) | (focus ? GROUP_FOCUS : 0);
      if (state === next) return;
      const changed = state ^ next;
      state = next;
      for (const [listener, mask] of listeners) if (mask & changed) listener();
    },
  };
}
