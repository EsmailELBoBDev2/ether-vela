// System-focus TVs (tvOS) search on the system's own search screen (the app's search route,
// hosting UISearchController with React results): the skin's fields there only open it.
import { tvFocus, type TvFocusMode } from '../../tv-focus';

/** Whether search happens on the system search screen rather than in the skin's field. */
export function systemSearch(mode: TvFocusMode = tvFocus()): boolean {
  return mode === 'system';
}
