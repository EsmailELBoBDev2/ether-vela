import { expect, test } from 'bun:test';
import { backMenu, toggleMenu } from '../src/widgets/player/menu-stack';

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
