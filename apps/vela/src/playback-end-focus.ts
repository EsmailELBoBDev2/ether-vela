import { useEffect } from 'react';
import { focusElement } from '@vela/skin';
import { viewerInterruptedReturnSince } from '@vela/skin/src/route-focus';

let requestedTitle: string | undefined;

export function requestPlaybackEndFocus(titleId: string): void {
  requestedTitle = titleId;
}

/** A retained or newly opened detail page claims the focus request once it is on top. */
export function usePlaybackEndFocus(titleId: string | undefined, focused: boolean): void {
  useEffect(() => {
    if (!focused || !titleId || requestedTitle !== titleId) return;
    requestedTitle = undefined;
    const returned = Date.now();
    const frame = requestAnimationFrame(apply);
    const timers = [150, 400, 900, 1600].map(ms => setTimeout(apply, ms));
    function apply() {
      if (!viewerInterruptedReturnSince(returned)) focusElement(`detail-play:${titleId}`);
    }
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, [titleId, focused]);
}
