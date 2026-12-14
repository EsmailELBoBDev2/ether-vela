import type { Action } from '@vela/protocol/skin';

/** Header controls that can send Down into the current section without activating a link. */
export function entersSectionBody(action: Action | undefined, arg: string): boolean {
  return action === 'home' || action === 'library' || action === 'live'
    || (action === 'only' && arg === 'more');
}

/** At the top of Home, enter the visible hero without revealing a remembered shelf card. */
export function sectionDownDestination(body: number | undefined, hero: number | undefined, scrolled: boolean): number | undefined {
  return scrolled ? body : hero ?? body;
}
