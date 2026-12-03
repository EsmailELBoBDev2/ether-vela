export const GUIDE_REPEAT_PAUSE_MS = 200;

/** A repeat starts reduced rendering. A sequenced host must also confirm that input is quiet. */
export function heldGuideDirection(pause = GUIDE_REPEAT_PAUSE_MS) {
  let active = false;
  let lastInput = 0;
  let sequence: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const publish = (next: boolean) => {
    if (active === next) return;
    active = next;
    listeners.forEach(listener => listener());
  };
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
    sequence = undefined;
    publish(false);
  };
  return {
    snapshot: () => active,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    input(repeat: boolean, nextSequence?: number) {
      if (!repeat && !active) return;
      clearTimeout(timer);
      lastInput = Date.now();
      sequence = nextSequence;
      if (sequence === undefined) timer = setTimeout(clear, pause);
      publish(true);
    },
    quiet(suppliedSequence: number) {
      if (!active || sequence !== suppliedSequence) return;
      clearTimeout(timer);
      timer = setTimeout(clear, Math.max(0, pause - (Date.now() - lastInput)));
    },
    clear,
  };
}
