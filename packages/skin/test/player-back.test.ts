import { afterEach, describe, beforeEach, expect, test } from 'bun:test';
import { setTvHostFacts } from '../src/tv-focus';
import { watchBackAction } from '../src/widgets/player/back-action';

const state = {
  routeFocused: true,
  upNext: false,
  menuOpen: false,
  info: false,
  failed: false,
  disc: false,
  controlsVisible: true,
  statsShown: false,
};

afterEach(() => setTvHostFacts({ tvFocus: 'none', tvKeyboard: false }));

describe.each(['system', 'guided', 'none'] as const)('%s focus', tvFocus => {
  const tv = tvFocus !== 'none';
  beforeEach(() => setTvHostFacts({ tvFocus, tvKeyboard: false }));

  test('Back closes Up Next, a menu or Info before the controls', () => {
    expect(watchBackAction({ ...state, upNext: true, info: true })).toBe('menu');
    expect(watchBackAction({ ...state, menuOpen: true, info: true })).toBe('menu');
    expect(watchBackAction({ ...state, menuOpen: true })).toBe('menu');
    expect(watchBackAction({ ...state, info: true })).toBe('info');
    expect(watchBackAction({ ...state, info: true, controlsVisible: false })).toBe('info');
    expect(watchBackAction(state)).toBe(tv ? 'controls' : 'exit');
    expect(watchBackAction({ ...state, controlsVisible: false })).toBe('exit');
    // This device leaves the player on Back (its On launch setting): no hide, so no Back hand-off window.
    expect(watchBackAction({ ...state, backExits: true })).toBe('exit');
  });

  test('shown pinned stats take one Back after the menu, Info and the controls', () => {
    const pinned = { ...state, statsShown: true };
    expect(watchBackAction({ ...pinned, upNext: true })).toBe('menu');
    expect(watchBackAction({ ...pinned, menuOpen: true })).toBe('menu');
    expect(watchBackAction({ ...pinned, info: true })).toBe('info');
    expect(watchBackAction(pinned)).toBe(tv ? 'controls' : 'stats');
    expect(watchBackAction({ ...pinned, controlsVisible: false })).toBe('stats');
    expect(watchBackAction({ ...pinned, backExits: true })).toBe('stats');
    expect(watchBackAction({ ...pinned, routeFocused: false })).toBe('exit');
    expect(watchBackAction({ ...pinned, failed: true })).toBe('exit');
    expect(watchBackAction({ ...pinned, disc: true })).toBe('exit');
  });

  test('Back leaves failed playback and disc controls', () => {
    expect(watchBackAction({ ...state, failed: true })).toBe('exit');
    expect(watchBackAction({ ...state, failed: true, info: true })).toBe('exit');
    expect(watchBackAction({ ...state, failed: true, menuOpen: true })).toBe('menu');
    expect(watchBackAction({ ...state, disc: true, menuOpen: true })).toBe('exit');
    expect(watchBackAction({ ...state, disc: true, info: true })).toBe('info');
    expect(watchBackAction({ ...state, disc: true, info: true, menuOpen: true })).toBe('menu');
  });

  test('a covered watch cannot handle Up Next, Info or the controls', () => {
    const covered = { ...state, routeFocused: false };
    expect(watchBackAction({ ...covered, upNext: true })).toBe('exit');
    expect(watchBackAction({ ...covered, menuOpen: true, info: true })).toBe('exit');
    expect(watchBackAction(covered)).toBe('exit');
    expect(watchBackAction({ ...covered, menuOpen: true })).toBe(tv ? 'exit' : 'menu');
  });
});
