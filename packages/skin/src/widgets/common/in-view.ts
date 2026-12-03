// Whether a view is on screen, within a margin past the screen's edge: an IntersectionObserver
// on the web; on native, the view's window position checked while the app is in front. A view
// counts as coming into range only while the app is in the foreground; leaving is always reported.
import { useContext, useEffect, useRef, type RefObject } from 'react';
import { AppState, Dimensions, Platform, type HostInstance } from 'react-native';
import { ScreenActive } from '../../screen-active';
import { visibilityChanges } from './visibility-changes';

/** How far past the screen's edge counts as in range: below for a page, beyond the end for a row. */
export interface Reach {
  below: number;
  after: number;
}

const NATIVE_CHECK_MS = 400;

/** Reports each change of the view's visibility: true when it comes into range, false when it leaves. */
export function useVisibility(
  ref: RefObject<HostInstance | null>,
  reach: Reach,
  onChange: (visible: boolean) => void,
  revision?: string | number,
): void {
  const active = useContext(ScreenActive);
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (!active) { latest.current(false); return; }
    const node = ref.current;
    if (!node) return;
    const visibility = visibilityChanges(visible => latest.current(visible));
    const stop = Platform.OS === 'web'
      ? observeWeb(node as unknown as Element, reach, visibility.measure)
      : pollNative(node, reach, visibility.measure);
    return () => { visibility.stop(); stop(); };
  }, [active, ref, reach.below, reach.after, revision]);
}

/** A new page needs a fresh visibility reading after its layout commits. */
export function useInView(ref: RefObject<HostInstance | null>, reach: Reach, onEnter: () => void, revision?: string | number): void {
  useVisibility(ref, reach, visible => {
    if (visible) onEnter();
  }, revision);
}

function observeWeb(element: Element, reach: Reach, change: (visible: boolean) => void): () => void {
  const observer = new IntersectionObserver(
    entries => {
      const now = entries.some(entry => entry.isIntersecting);
      if (now && document.visibilityState !== 'visible') return;
      change(now);
    },
    { rootMargin: `0px ${reach.after}px ${reach.below}px 0px` },
  );
  observer.observe(element);
  return () => observer.disconnect();
}

function pollNative(node: HostInstance, reach: Reach, change: (visible: boolean) => void): () => void {
  let disposed = false;
  const check = () => {
    if (AppState.currentState !== 'active') return;
    node.measureInWindow((x, y, width, height) => {
      if (disposed) return;
      const screen = Dimensions.get('window');
      const visible = width > 0 || height > 0;
      const now =
        visible &&
        x < screen.width + reach.after &&
        x + width > 0 &&
        y < screen.height + reach.below &&
        y + height > 0;
      change(now);
    });
  };
  check();
  const timer = setInterval(check, NATIVE_CHECK_MS);
  return () => { disposed = true; clearInterval(timer); };
}
