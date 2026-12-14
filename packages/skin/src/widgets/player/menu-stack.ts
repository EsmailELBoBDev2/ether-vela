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

/** The dialog and the route can both report the same hardware press. Pair only
 * opposite deliveries, so two presses on the same input always work. */
export function menuBackGuard() {
  let previous: { source: 'dialog' | 'route'; at: number } | undefined;
  return (source: 'dialog' | 'route', at: number) => {
    if (previous && previous.source !== source && at - previous.at < 100) {
      previous = undefined;
      return false;
    }
    previous = { source, at };
    return true;
  };
}
