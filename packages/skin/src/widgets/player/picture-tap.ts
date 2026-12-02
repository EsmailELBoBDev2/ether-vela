// What a finger or a pen on the picture does (phones, tablets and touch browsers, chrome.tsx): one
// tap shows a hidden chrome or hides a standing one.
import { PICTURE_TEST_ID } from './remote-actions';

/** What the page's pointer listener (idle.ts) reads of an event. */
export interface PagePointer {
  type: string;
  pointerType?: string;
  /** The buttons held: none while a pen only hovers. */
  buttons?: number;
  target: unknown;
}

/**
 * A finger or a pen pressed on the picture. That press is the picture's own tap, which decides
 * between showing and hiding from how the chrome stood before it, so the page must not wake the
 * chrome for it first: every tap on a hidden chrome would then hide what its own press had just
 * shown. A mouse, and a pen that only hovers, wake the chrome as any pointer movement does.
 */
export function pictureTouch(event: PagePointer): boolean {
  if (!event.pointerType || event.pointerType === 'mouse') return false;
  if (event.type !== 'pointerdown' && !event.buttons) return false;
  const target = event.target as { getAttribute?(name: string): string | null } | null;
  return target?.getAttribute?.('data-testid') === PICTURE_TEST_ID;
}
