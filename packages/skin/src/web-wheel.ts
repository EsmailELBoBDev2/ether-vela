const WHEEL_SEQUENCE_MS = 250;

type WheelStep = { target: number; at: number; delta: number };

/** A notch extends an unfinished scroll in the same direction. Reversing
 * starts from the picture on screen so the next notch responds immediately. */
export function wheelDestination(current: number, delta: number, min: number, max: number, at: number, previous?: WheelStep) {
  const extending = previous && at - previous.at < WHEEL_SEQUENCE_MS
    && Math.sign(previous.delta) === Math.sign(delta);
  return { target: Math.max(min, Math.min(max, (extending ? previous.target : current) + delta)), at, delta };
}

export function listenForWebWheel(scroller: HTMLElement, horizontal: boolean) {
  const view = scroller.ownerDocument.defaultView;
  if (!view || !('scrollBehavior' in scroller.style)) return;
  const previousHint = scroller.style.willChange;
  const hint = !horizontal && view.getComputedStyle(scroller).willChange === 'auto';
  if (hint) scroller.style.willChange = 'scroll-position';
  const reducedMotion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const overflow = horizontal ? 'overflowX' : 'overflowY';
  const extent = (node: HTMLElement) => horizontal ? node.scrollWidth - node.clientWidth : node.scrollHeight - node.clientHeight;
  let previous: WheelStep | undefined;
  const reset = () => { previous = undefined; };
  const wheel = (event: WheelEvent) => {
    if (event.defaultPrevented || !event.cancelable || reducedMotion.matches || event.ctrlKey || event.metaKey || event.altKey) return;
    const across = horizontal && event.shiftKey && !event.deltaX;
    const primary = horizontal && !across ? event.deltaX : event.deltaY;
    const cross = horizontal && !across ? event.deltaY : event.deltaX;
    // Leave continuous, diagonal and inertial trackpad packets with the
    // browser's compositor. A mouse notch can arrive as lines or whole pixels.
    if (!primary || cross || (event.deltaMode === 0 && (!Number.isInteger(primary) || Math.abs(primary) < 80))) {
      reset();
      return;
    }
    if (!horizontal && event.shiftKey) return;
    const size = extent(scroller);
    if (size <= 0) return;
    for (const node of event.composedPath()) {
      if (node === scroller) break;
      if (node instanceof HTMLElement && extent(node) > 1 && /^(auto|scroll)$/.test(view.getComputedStyle(node)[overflow])) return;
    }
    const viewport = horizontal ? scroller.clientWidth : scroller.clientHeight;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport : 1;
    const rtl = horizontal && view.getComputedStyle(scroller).direction === 'rtl';
    const current = horizontal ? scroller.scrollLeft : scroller.scrollTop;
    const delta = primary * unit;
    previous = wheelDestination(current, delta, rtl ? -size : 0, rtl ? 0 : size, event.timeStamp, previous);
    if (Math.abs(previous.target - current) < 0.5) return;
    event.preventDefault();
    // RN Web assigns its own scrollTo method to the element. Use the DOM
    // operation so the scroll itself stays on the browser compositor.
    const scrollTo: (this: Element, options: ScrollToOptions) => void = Element.prototype.scrollTo;
    scrollTo.call(scroller, {
      [horizontal ? 'left' : 'top']: previous.target, behavior: 'smooth',
    });
  };
  scroller.addEventListener('wheel', wheel, { passive: false });
  scroller.addEventListener('pointerdown', reset, true);
  scroller.addEventListener('keydown', reset, true);
  return () => {
    scroller.removeEventListener('wheel', wheel);
    scroller.removeEventListener('pointerdown', reset, true);
    scroller.removeEventListener('keydown', reset, true);
    if (hint && scroller.style.willChange === 'scroll-position') scroller.style.willChange = previousHint;
  };
}
