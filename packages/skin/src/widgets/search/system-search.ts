import type { SkinHost } from '../../host';
import { tvFocus, type TvFocusMode } from '../../tv-focus';

/** Whether search happens on the system search screen rather than in the skin's field. */
export function systemSearch(mode: TvFocusMode = tvFocus()): boolean {
  return mode === 'system';
}

export function openSystemSearch(host: Pick<SkinHost, 'dispatch'>): void {
  host.dispatch('search', '');
}
