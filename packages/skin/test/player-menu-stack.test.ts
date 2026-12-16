import { expect, test } from 'bun:test';
import { backMenu, initialMenus, reduceMenus, toggleMenu } from '../src/widgets/player/menu-stack';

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

test('only dismissal replaces a dialog with a remaining page', () => {
  const open = { toggle: 'more' } as const;
  const more = reduceMenus(reduceMenus(initialMenus, open), 'show');
  const child = reduceMenus(more, { toggle: 'audio', from: 'player-audio-button' });
  const parent = reduceMenus(child, 'dialog');
  expect(parent.stack).toEqual({ menu: 'more', focus: 'player-audio-button' });
  expect(parent.dialogKey).toBe(more.dialogKey);
  expect(reduceMenus(parent, 'route')).toEqual(parent);
  const dismissed = reduceMenus(parent, 'dismiss');
  expect(dismissed.dialogShown).toBe(false);
  expect(dismissed.dialogKey).not.toBe(parent.dialogKey);
  expect(reduceMenus(dismissed, 'show').dialogShown).toBe(true);
  const closed = reduceMenus(dismissed, 'route');
  expect(closed.stack).toEqual({ menu: null, focus: 'player-more-button' });
  expect(reduceMenus(closed, 'dismiss')).toBe(closed);
  expect(reduceMenus(closed, open).stack).toEqual({ menu: 'more' });
});

test('Back moves at most one level per press across dialog lifetimes', () => {
  function visit(state: typeof initialMenus, presented: boolean, remaining: number) {
    expect(state.dialogShown).toBe(presented);
    if (!remaining) return;
    const next = (result: typeof initialMenus, shown: boolean) => visit(result, shown, remaining - 1);
    if (!state.stack.menu) {
      expect(reduceMenus(state, 'dismiss')).toBe(state);
      next(reduceMenus(state, { toggle: 'more' }), false);
      return;
    }
    if (!presented) next(reduceMenus(state, 'show'), true);
    if (state.stack.menu === 'more') {
      next(reduceMenus(state, { toggle: 'audio', from: 'player-audio-button' }), presented);
    }
    const expected = state.stack.from ? 'more' : null;
    if (presented) {
      next(reduceMenus(state, 'dismiss'), false);
      next(reduceMenus(state, 'unmount'), false);
      for (const press of [['dialog'], ['dialog', 'route'], ['route', 'dialog']] as const) {
        let result = state;
        for (const event of press) result = reduceMenus(result, event);
        expect(result.stack.menu).toBe(expected);
        next(result, expected !== null);
      }
    } else {
      const result = reduceMenus(state, 'route');
      expect(result.stack.menu).toBe(expected);
      next(result, false);
    }
  }
  visit(initialMenus, false, 8);
});

test('one Back closes the direct Audio dialog and returns focus to its opener in any delivery order', () => {
  const open = reduceMenus(reduceMenus(initialMenus, { toggle: 'audio' }), 'show');
  for (const [first, ...duplicates] of [
    ['dismiss'], ['dismiss', 'dialog', 'route'], ['route', 'dismiss', 'dialog'], ['dialog', 'route', 'dismiss'],
  ] as const) {
    const closed = reduceMenus(open, first);
    expect(closed.stack).toEqual({ menu: null, focus: 'player-audio-button' });
    expect(closed.dialogShown).toBe(false);
    expect(closed.dialogKey).toBe(open.dialogKey);
    for (const duplicate of duplicates) expect(reduceMenus(closed, duplicate)).toBe(closed);
  }
});

test('an Audio menu in the player press scope closes from one route Back', () => {
  const open = reduceMenus(initialMenus, { toggle: 'audio' });
  const closed = reduceMenus(open, 'route');
  expect(closed.stack).toEqual({ menu: null, focus: 'player-audio-button' });
  expect(reduceMenus(closed, 'route')).toBe(closed);
});
