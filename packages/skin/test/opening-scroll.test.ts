import { expect, test } from 'bun:test';
import { libraryStatusShown, opensAtTop, opensWithFocus, pinOpeningScroll, viewerScrollIntent } from '../src/opening-scroll';

test('title and plugin-screen details open at the top', () => {
  expect(opensAtTop('title')).toBe(true);
  expect(opensAtTop('screen')).toBe(true);
  expect(opensAtTop('home')).toBe(false);
  expect(opensAtTop('collection')).toBe(false);
});

test('a route opens with focus on a TV and on a web detail page, never on native touch', () => {
  for (const route of ['home', 'title', 'screen', 'library']) expect(opensWithFocus(route, true, 'android')).toBe(true);
  expect(opensWithFocus('title', false, 'web')).toBe(true);
  expect(opensWithFocus('screen', false, 'web')).toBe(true);
  expect(opensWithFocus('home', false, 'web')).toBe(false);
  for (const os of ['android', 'ios']) for (const route of ['title', 'screen', 'home']) expect(opensWithFocus(route, false, os)).toBe(false);
});

test('opening scroll stays pinned only through focus settlement and before viewer input', () => {
  expect(pinOpeningScroll(1_000, 2_400, false)).toBe(true);
  expect(pinOpeningScroll(1_000, 2_401, false)).toBe(false);
  expect(pinOpeningScroll(1_000, 1_100, true)).toBe(false);
});

test('a wheel, trackpad, touch, scrollbar press or scrolling key is the viewer moving, never pinned back', () => {
  for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'mousedown']) expect(viewerScrollIntent({ type })).toBe(true);
  for (const key of ['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End', ' ']) expect(viewerScrollIntent({ type: 'keydown', key })).toBe(true);
  expect(viewerScrollIntent({ type: 'keydown', key: 'a' })).toBe(false);
  // The scroll event itself says nothing about who moved the page: focus scrolls too.
  expect(viewerScrollIntent({ type: 'scroll' })).toBe(false);
  expect(viewerScrollIntent({ type: 'focus' })).toBe(false);
  // Within the settle, viewer input ends the pin at once.
  expect(pinOpeningScroll(1_000, 1_200, viewerScrollIntent({ type: 'wheel' }))).toBe(false);
});

test('a library route shows its status only once the empty or failed answer has settled', () => {
  const items = (count: number) => ({ items: Array.from({ length: count }, (_, i) => ({ id: `t${i}` })) });
  const page = (count: number, more: object = {}) => ({ loading: false, view: 'library' as const, viewLoad: 'ready' as const, model: items(count), ...more });
  const shown = (env: object) => libraryStatusShown({ route: 'library', load: 'ready', ...env } as never);
  // Settled on nothing, or failed: the status shows (the route then starts it at the top).
  expect(shown({ library: page(0) })).toBe(true);
  expect(shown({ load: 'failed', library: page(0, { viewLoad: 'failed' }) })).toBe(true);
  expect(shown({ load: 'failed' })).toBe(true);
  // A populated grid, and the earlier answer shown while the new one is read, keep their place.
  expect(shown({ library: page(24) })).toBe(false);
  expect(shown({ library: page(24, { viewLoad: 'loading' }) })).toBe(false);
  expect(shown({ library: page(0, { viewLoad: 'loading' }) })).toBe(false);
  expect(shown({ library: page(0, { loading: true }) })).toBe(false);
  expect(shown({ load: 'loading' })).toBe(false);
  // Other views have their own rows and states; other routes are not libraries.
  expect(shown({ library: page(0, { view: 'collections' }) })).toBe(false);
  expect(libraryStatusShown({ route: 'home', load: 'failed' } as never)).toBe(false);
});
