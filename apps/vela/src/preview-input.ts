import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

const hoverQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(any-hover: hover)') : undefined;
// Some desktop WebViews report no hover even with a mouse attached. A trusted mouse
// pointer movement is also a host capability signal. Touch events never set it.
let observedMouse = false;
const readHover = () => observedMouse || hoverQuery?.matches === true;
const subscribeHover = (changed: () => void) => {
  if (typeof window === 'undefined' || !hoverQuery) return () => {};
  const mouseMoved = (event: PointerEvent) => {
    if (observedMouse || event.pointerType !== 'mouse' || !event.isTrusted) return;
    observedMouse = true;
    changed();
  };
  hoverQuery.addEventListener('change', changed);
  window.addEventListener('pointermove', mouseMoved, { passive: true });
  return () => {
    hoverQuery.removeEventListener('change', changed);
    window.removeEventListener('pointermove', mouseMoved);
  };
};

export function usePreviewInput() {
  return { pointerHover: useSyncExternalStore(subscribeHover, readHover, () => false), focusNavigation: Platform.isTV };
}
