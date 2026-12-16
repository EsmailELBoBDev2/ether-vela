import type { MenuName } from './menus';

export type Menu = MenuName | 'chapters' | 'more' | 'volume' | 'preferences';
export interface MenuStack {
  menu: Menu | null;
  /** Only a press inside More pushes a second page. */
  from?: string;
  focus?: string;
}

export function toggleMenu(current: MenuStack, menu: Menu, from?: string): MenuStack {
  if (current.menu === menu || (menu === 'more' && current.from)) return { menu: null };
  return from && current.menu === 'more' ? { menu, from } : { menu };
}

export function backMenu(current: MenuStack, source: 'route' | 'dialog' | 'button' = 'button', dialogShown = false): MenuStack {
  const { menu, from } = current;
  if (!menu) return current;
  // A top-level Audio dialog can deliver Back through the player scope while it
  // retains native focus during an audio reload. Either delivery closes it once.
  // A nested menu still lets the dialog own the transition to its parent.
  if (source === 'route' && dialogShown && (menu !== 'audio' || from)) return current;
  if (from) return { menu: 'more', focus: from };
  const button = menu === 'subtitles' ? 'cc' : menu;
  return { menu: null, focus: `player-${button}-button` };
}

export const initialMenus = { stack: { menu: null } as MenuStack, dialogShown: false, dialogKey: 0 };
type MenuEvent = 'show' | 'dismiss' | 'unmount' | 'route' | 'dialog' | 'button'
  | { toggle: Menu; from?: string } | { open: Menu | null };

export function reduceMenus(state: typeof initialMenus, event: MenuEvent): typeof initialMenus {
  const { stack, dialogShown, dialogKey } = state;
  if (event === 'show') return stack.menu ? { ...state, dialogShown: true } : state;
  if (event === 'unmount') return dialogShown ? { ...state, dialogShown: false } : state;
  // tvOS can dismiss the native Audio modal before delivering its request-close
  // event. End the menu here so it cannot mount a replacement over the player.
  if (event === 'dismiss' && dialogShown && stack.menu === 'audio' && !stack.from) {
    return { ...state, stack: backMenu(stack, 'dialog'), dialogShown: false };
  }
  // Request-close changes the page. Only a native dismissal ends the presentation.
  // A remaining parent needs a fresh dialog even though its panel is still mounted.
  if (event === 'dismiss') return dialogShown
    ? { ...state, dialogShown: false, dialogKey: dialogKey + 1 } : state;
  const next = typeof event === 'string' ? backMenu(stack, event, dialogShown)
    : 'toggle' in event ? toggleMenu(stack, event.toggle, event.from) : { menu: event.open };
  return next === stack ? state : { ...state, stack: next, dialogShown: dialogShown && next.menu !== null };
}
