/** Keep the last absolute target in each short input burst. The deadline stays
 * fixed so a held key or live pointer gesture can never postpone it indefinitely. */
export function seekBurst<T>(delayMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: { target: T; dispatch: (target: T) => void; keepOnFocusChange: boolean } | undefined;

  function take() {
    clearTimeout(timer);
    timer = undefined;
    const item = pending;
    pending = undefined;
    return item;
  }

  return {
    submit(target: T, dispatch: (target: T) => void, keepOnFocusChange = false) {
      pending = { target, dispatch, keepOnFocusChange };
      timer ??= setTimeout(() => {
        const item = take();
        item?.dispatch(item.target);
      }, delayMs);
    },
    take: () => take()?.target,
    cancel() { take(); },
    focusChanged() {
      if (!pending?.keepOnFocusChange) take();
    },
  };
}
