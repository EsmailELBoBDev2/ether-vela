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

test('only the presented dialog pops a page in either delivery order', () => {
  const child = toggleMenu({ menu: 'more' }, 'audio', 'player-audio-button');
  for (const order of [['route', 'dialog'], ['dialog', 'route']] as const) {
    let stack = child;
    for (const source of order) {
      const before = stack;
      stack = backMenu(stack, source, true);
      if (source === 'route') expect(stack).toBe(before);
    }
    expect(stack).toEqual({ menu: 'more', focus: 'player-audio-button' });
  }
  expect(backMenu(child, 'route', false)).toEqual({ menu: 'more', focus: 'player-audio-button' });
});

test('two consecutive deliberate Back presses pop both pages without a delay', () => {
  const child = toggleMenu({ menu: 'more' }, 'audio', 'player-audio-button');
  const more = backMenu(child, 'dialog', true);
  expect(backMenu(more, 'dialog', true)).toEqual({ menu: null, focus: 'player-more-button' });
  const positioning = backMenu(child, 'route', false);
  expect(backMenu(positioning, 'dialog', true)).toEqual({ menu: null, focus: 'player-more-button' });
});
