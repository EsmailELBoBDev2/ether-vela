/** At most one repeat waiting behind the move being presented. Explicit presses stay in order. */
export function guideDirectionQueue() {
  const presses: string[] = [];
  let repeat: string | undefined;
  let awaitingCommit: 'press' | 'repeat' | undefined;
  const quiet = () => { repeat = undefined; };
  return {
    input(key: string, isRepeat: boolean) {
      if (isRepeat) repeat = key;
      else {
        quiet();
        presses.push(key);
      }
    },
    peek: () => awaitingCommit ? undefined : presses[0] ?? repeat,
    take() {
      if (presses.length) {
        presses.shift();
        return false;
      }
      quiet();
      return true;
    },
    waitForCommit(isRepeat = false) { awaitingCommit = isRepeat ? 'repeat' : 'press'; },
    committed() { awaitingCommit = undefined; },
    waitingRepeat: () => awaitingCommit === 'repeat',
    idle: () => !awaitingCommit && presses.length === 0 && repeat === undefined,
    quiet,
    clear() {
      presses.length = 0;
      quiet();
      awaitingCommit = undefined;
    },
  };
}
