import { expect, test } from 'bun:test';
import { backMenu, menuBackGuard, toggleMenu } from '../src/widgets/player/menu-stack';

test('Back restores the opening action, then More on the bar', () => {
  const root = toggleMenu({ menu: null }, 'more');
  for (const menu of ['audio', 'quality', 'preferences', 'sleep', 'speed', 'chapters'] as const) {
    const opener = `player-${menu}-button`;
    const child = toggleMenu(root, menu, opener);
    expect(backMenu(child)).toEqual({ menu: 'more', focus: opener });
    expect(backMenu(backMenu(child))).toEqual({ menu: null, focus: 'player-more-button' });
    expect(toggleMenu(child, 'more')).toEqual({ menu: null });
  }
});

test('direct buttons replace an open menu without inheriting its parent', () => {
  const audio = toggleMenu({ menu: 'more' }, 'audio', 'player-audio-button');
  expect(backMenu(toggleMenu(audio, 'quality'))).toEqual({ menu: null, focus: 'player-quality-button' });
  expect(backMenu(toggleMenu(audio, 'subtitles'))).toEqual({ menu: null, focus: 'player-cc-button' });
});

test('one hardware press delivered to both owners pops only one page', () => {
  for (const first of ['dialog', 'route'] as const) {
    const accept = menuBackGuard();
    let stack = toggleMenu({ menu: 'more' }, 'audio', 'player-audio-button');
    if (accept(first, 100)) stack = backMenu(stack);
    if (accept(first === 'route' ? 'dialog' : 'route', 116)) stack = backMenu(stack);
    expect(stack).toEqual({ menu: 'more', focus: 'player-audio-button' });
    expect(accept(first, 130)).toBe(true);
    expect(accept(first, 150)).toBe(true);
    expect(accept(first === 'route' ? 'dialog' : 'route', 400)).toBe(true);
  }
});
