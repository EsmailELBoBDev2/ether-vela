/** Explicit presses stay in order, with at most one repeat waiting for presentation. */
export function guideDirectionQueue() {
  const presses: string[] = [];
  let repeat: string | undefined;
  let waiting: { key: string; repeat: boolean } | undefined;
  let awaitingCommit: 'press' | 'repeat' | undefined;
  const quiet = () => {
    repeat = undefined;
    if (waiting?.repeat) waiting = undefined;
  };
  const head = () => waiting?.key ?? presses[0] ?? repeat;
  const take = () => {
    if (waiting) {
      const entry = waiting;
      waiting = undefined;
      return entry.repeat;
    }
    if (presses.length) {
      presses.shift();
      return false;
    }
    quiet();
    return true;
  };
  return {
    input(key: string, isRepeat: boolean) {
      if (waiting && (!isRepeat || key !== waiting.key)) waiting = undefined;
      if (isRepeat) {
        if (!waiting) repeat = key;
      } else {
        quiet();
        presses.push(key);
      }
    },
    peek: () => awaitingCommit ? undefined : head(),
    take,
    /** Retry this move when listings arrive, unless later input has superseded it. */
    waitForListings() {
      const key = head();
      if (key === undefined) return false;
      const wasRepeat = take();
      if (presses.length || (repeat !== undefined && repeat !== key)) return false;
      repeat = undefined;
      waiting = { key, repeat: wasRepeat };
      return true;
    },
    waitForCommit(isRepeat = false) { awaitingCommit = isRepeat ? 'repeat' : 'press'; },
    committed() { awaitingCommit = undefined; },
    waitingRepeat: () => awaitingCommit === 'repeat',
    idle: () => !awaitingCommit && head() === undefined,
    quiet,
    clear() {
      presses.length = 0;
      waiting = undefined;
      quiet();
      awaitingCommit = undefined;
    },
  };
}
