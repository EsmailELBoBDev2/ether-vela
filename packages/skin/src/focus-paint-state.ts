/** Focus from the UI thread owns the paint once the button starts reporting native events.
 * The JS capture handlers can trail a later native focus move by several frames. */
export function paintsFocus(native: boolean | null, fallback: boolean | undefined, child: boolean | undefined, hidden: boolean | undefined): boolean {
  'worklet';
  return !hidden && !!(child || (native ?? fallback));
}

/** The host can apply these opacities during a native focus move until React's paint arrives. */
export function outlineOpacity(
  nativeFocusOutline: boolean, selected: boolean, reactFocused: boolean,
  childFocused: boolean | undefined, hidden: boolean | undefined,
) {
  'worklet';
  const opacity = Number(paintsFocus(reactFocused, false, childFocused, hidden) === selected);
  if (!nativeFocusOutline) return { opacity };
  const blurred = Number(paintsFocus(false, false, childFocused, hidden) === selected);
  const focused = Number(paintsFocus(true, false, childFocused, hidden) === selected);
  return { opacity, native: { blurred, focused } };
}

interface FocusMotion {
  opacity: number;
  transform: string | readonly unknown[];
}

/** Fixed artwork frames can leave the host's transform and opacity alone during focus. */
export function focusMotionChanges(idle: FocusMotion, selected: FocusMotion): boolean {
  return idle.opacity !== selected.opacity
    || (idle.transform !== selected.transform && (idle.transform.length > 0 || selected.transform.length > 0));
}
