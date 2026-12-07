import { useContext, useEffect, useRef, type ElementRef } from 'react';
import { TextInput } from 'react-native';
import { focusTarget } from '../../escape';
import { ScreenActive } from '../../screen-active';
import { receivesRemoteSearch, remoteEventSource } from '../../tv-focus';
import { shouldRefocusSearch } from './focus-policy';
/** Every skin's search field participates in the same header search action. */
export function useSearchFocus() {
  const input = useRef<ElementRef<typeof TextInput>>(null);
  const active = useContext(ScreenActive);
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    let requested = -Infinity;
    const focus = (force = false) => {
      const target = input.current;
      const now = Date.now();
      const focused = !!target?.isFocused();
      const refocus = shouldRefocusSearch(focused, requested, now);
      requested = now;
      if (target && focused && (force || remoteEventSource() === 'android' && refocus)) {
        // Android may have focused the field during a slide without opening its IME.
        target.blur();
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => { if (input.current === target) target.focus(); });
      } else if (!focused) target?.focus();
    };
    const unregister = focusTarget('vela-search')({ focus: () => focus() });
    const unregisterEditor = receivesRemoteSearch()
      ? focusTarget('vela-search-editor')({ focus: () => focus(true) })
      : undefined;
    return () => { cancelAnimationFrame(frame); unregister?.(); unregisterEditor?.(); };
  }, [active]);
  return input;
}
