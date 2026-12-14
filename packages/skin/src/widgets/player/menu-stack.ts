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

export function backMenu({ menu, from }: MenuStack): MenuStack {
  if (from) return { menu: 'more', focus: from };
  const button = menu === 'subtitles' ? 'cc' : menu;
  return menu ? { menu: null, focus: `player-${button}-button` } : { menu: null };
}
