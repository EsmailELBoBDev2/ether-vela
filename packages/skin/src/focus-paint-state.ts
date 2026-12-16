/** Focus from the UI thread owns the paint once the button starts reporting native events.
 * The JS capture handlers can trail a later native focus move by several frames. */
export function paintsFocus(native: boolean | null, fallback: boolean | undefined, child: boolean | undefined, hidden: boolean | undefined): boolean {
  'worklet';
  return !hidden && !!(child || (native ?? fallback));
}
