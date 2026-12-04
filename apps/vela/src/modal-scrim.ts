/** Share one scrim between consecutive detail frames, even while the upper frame animates. */
export function detailFrames() {
  const mounted = new Set<string>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(listener => listener());
  return {
    mount(key: string) {
      mounted.add(key);
      changed();
      return () => {
        mounted.delete(key);
        changed();
      };
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    needsScrim(previous?: string) {
      return previous === undefined || !mounted.has(previous);
    },
  };
}
