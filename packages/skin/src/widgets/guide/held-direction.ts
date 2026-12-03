export const GUIDE_REPEAT_PAUSE_MS = 200;

/** A repeat starts reduced rendering. A sequenced host must also confirm that input is quiet. */
export function heldGuideDirection(pause = GUIDE_REPEAT_PAUSE_MS) {
  let active = false;
  let lastInput = 0;
  let sequence: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let quietElapsed = false;
  let finishPresentation: (() => void) | null | undefined;
  const listeners = new Set<() => void>();
  const quietListeners = new Set<() => void>();
  const notifyQuiet = () => quietListeners.forEach(listener => listener());

  const publish = (next: boolean) => {
    if (active === next) return;
    active = next;
    listeners.forEach(listener => listener());
  };
  const clear = () => {
    clearTimeout(timer);
    timer = undefined;
    sequence = undefined;
    quietElapsed = false;
    finishPresentation = undefined;
    publish(false);
  };
  const finish = () => {
    if (!active || !quietElapsed || finishPresentation === null) return;
    finishPresentation?.();
    clear();
  };
  const expire = () => {
    if (sequence === undefined) notifyQuiet();
    quietElapsed = true;
    finish();
  };
  return {
    snapshot: () => active,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    subscribeQuiet(listener: () => void) {
      quietListeners.add(listener);
      return () => { quietListeners.delete(listener); };
    },
    input(repeat: boolean, nextSequence?: number) {
      if (!repeat && !active) return;
      clearTimeout(timer);
      quietElapsed = false;
      lastInput = Date.now();
      sequence = nextSequence;
      if (sequence === undefined) timer = setTimeout(expire, pause);
      publish(true);
    },
    quiet(suppliedSequence: number) {
      if (!active || sequence !== suppliedSequence) return false;
      clearTimeout(timer);
      timer = setTimeout(expire, Math.max(0, pause - (Date.now() - lastInput)));
      notifyQuiet();
      return true;
    },
    waitForPresentation() { finishPresentation = null; },
    presented(commit: () => void) {
      finishPresentation = commit;
      finish();
    },
    clear,
  };
}
