import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

const hoverQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(any-hover: hover)') : undefined;
const readHover = () => hoverQuery?.matches === true;
const subscribeHover = (changed: () => void) => {
  hoverQuery?.addEventListener('change', changed);
  return () => hoverQuery?.removeEventListener('change', changed);
};

export function usePreviewInput() {
  return { pointerHover: useSyncExternalStore(subscribeHover, readHover, () => false), focusNavigation: Platform.isTV };
}
