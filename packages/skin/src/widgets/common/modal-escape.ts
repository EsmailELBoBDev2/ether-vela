import { useLayoutEffect, useRef } from 'react';

const dialogs = new Set<() => void>();
let claimed = false;
let unlisten: (() => void) | undefined;

/** Only the top modal handles Escape. Keep its release away from RN Web's keyup
 * handler, even if the press already unmounted the modal. */
export function useModalEscape(open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    if (!open || typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    const dismiss = () => close.current();
    dialogs.add(dismiss);
    listen();
    return () => {
      dialogs.delete(dismiss);
      stopIfIdle();
    };
  }, [open]);
}

function stopIfIdle() {
  if (!claimed && !dialogs.size) {
    unlisten?.();
    unlisten = undefined;
  }
}

function listen() {
  if (unlisten) return;
  const swallow = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const down = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    if (!event.repeat) claimed = false;
    const dismiss = [...dialogs].pop();
    if (!dismiss && !claimed) {
      stopIfIdle();
      return;
    }
    swallow(event);
    claimed = true;
    if (!event.repeat) dismiss?.();
  };
  const release = () => {
    claimed = false;
    stopIfIdle();
  };
  const up = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !claimed) return;
    swallow(event);
    release();
  };
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', up, true);
  window.addEventListener('blur', release);
  unlisten = () => {
    window.removeEventListener('keydown', down, true);
    window.removeEventListener('keyup', up, true);
    window.removeEventListener('blur', release);
  };
}
