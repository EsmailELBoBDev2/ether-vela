/** Keep the last absolute target in each short input burst. The deadline stays
 * fixed so a held key or live pointer gesture can never postpone it indefinitely. */
export function seekBurst<T>(delayMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: (() => void) | undefined;

  return {
    submit(target: T, dispatch: (target: T) => void) {
      pending = () => dispatch(target);
      timer ??= setTimeout(() => {
        timer = undefined;
        const send = pending;
        pending = undefined;
        send?.();
      }, delayMs);
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
      pending = undefined;
    },
  };
}
