import { expect, test } from 'bun:test';
import { homeFocusOwner, preferredFocusDestination } from '../src/home-focus-owner';

test('a shelf retires the featured outline even if native blur never arrives', () => {
  const owner = homeFocusOwner<string, string>();
  const cleared: string[] = [];
  owner.focus('featured', () => cleared.push('featured'), 'hero', () => cleared.push('hero handoff'));
  owner.focus('shelf', () => cleared.push('shelf'));
  owner.blur('featured');
  expect(cleared).toEqual(['featured', 'hero handoff']);
});

test('moving within the hero clears the old outline and preserves the hero handoff', () => {
  const owner = homeFocusOwner<string, string>();
  const cleared: string[] = [];
  owner.focus('play', () => cleared.push('play'), 'hero', () => cleared.push('hero handoff'));
  owner.blur('play');
  owner.focus('more', () => cleared.push('more'), 'hero', () => cleared.push('hero handoff'));
  expect(cleared).toEqual(['play']);
  owner.focus('header', () => cleared.push('header'));
  expect(cleared).toEqual(['play', 'more', 'hero handoff']);
});

test('the main Home tab remains the destination while secondary Home controls turn over', () => {
  let destination: string | undefined;
  const register = preferredFocusDestination<string>(target => { destination = target; });
  const removeTab = register('tab', 2);
  const removeSecondary = register('secondary', 1);
  expect(destination).toBe('tab');
  removeSecondary();
  expect(destination).toBe('tab');
  const removeReplacement = register('replacement', 1);
  removeTab();
  expect(destination).toBe('replacement');
  removeReplacement();
  expect(destination).toBeUndefined();
});

test('a control focused before Home came on show is told to clear itself', () => {
  const owner = homeFocusOwner<object, object>();
  const more = {}, play = {};
  let cleared = 0;
  // The menu's More was focused on Live TV; Home's owner first hears of it when it loses focus.
  expect(owner.blur(more)).toBe(false);
  owner.focus(play, () => { cleared++; });
  expect(owner.blur(more)).toBe(false);
  expect(cleared).toBe(0);
  expect(owner.blur(play)).toBe(true);
  expect(cleared).toBe(1);
});
