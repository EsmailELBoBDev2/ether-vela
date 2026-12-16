import { runOnJS, runOnUI } from 'react-native-reanimated';
import { homeWarmFrameBudget, homeWarmHasTime } from './lazy-items';
import { onViewerPress } from './route-focus';

let pending: (() => void) | undefined;

export function cancelHomeShelfWarm() {
  pending?.();
}

/** Speculative artwork gets a turn only after a painted settle frame and an idle JS slice. */
export function warmNextHomeShelf(draw: () => void, hasInput: () => boolean): () => void {
  cancelHomeShelfWarm();
  if (typeof requestIdleCallback !== 'function' || typeof cancelIdleCallback !== 'function') return () => {};
  let idle: number | undefined;
  const cancel = () => {
    if (pending !== cancel) return;
    pending = undefined;
    if (idle !== undefined) cancelIdleCallback(idle);
    removePressListener();
  };
  const removePressListener = onViewerPress(cancel);
  const afterFrame = (frameMs: number) => {
    if (pending !== cancel) return;
    if (frameMs > homeWarmFrameBudget || hasInput()) {
      cancel();
      return;
    }
    idle = requestIdleCallback(deadline => {
      idle = undefined;
      if (pending !== cancel) return;
      const canDraw = homeWarmHasTime(frameMs, deadline.timeRemaining(), hasInput());
      cancel();
      if (canDraw) draw();
    });
  };
  pending = cancel;
  runOnUI(() => {
    'worklet';
    requestAnimationFrame(first => {
      requestAnimationFrame(second => runOnJS(afterFrame)(second - first));
    });
  })();
  return cancel;
}
