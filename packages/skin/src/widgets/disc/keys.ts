// Pure key mapping and scene input resolution for DiscScene (shared across web, TV, and mobile hosts).
import { nextButton, type DiscDirection, type DiscKey, type MenuButton, type MenuScene } from '@vela/core';
import { resolveInitialFocus } from './clock';

export type NextButtonFn = (
  scene: MenuScene,
  focus: string | undefined,
  direction: DiscDirection,
) => string | undefined;

export type SceneKeyResolution =
  | { kind: 'select'; button: MenuButton }
  | { kind: 'activate'; button: MenuButton; selectFirst: boolean }
  | { kind: 'key'; key: DiscKey }
  | { kind: 'noop' };

/** Map a DOM / keyboard `event.key` string to a normalized DiscKey, or null if unrelated. */
export function mapKeyboardKey(key: string): DiscKey | null {
  switch (key) {
    case 'ArrowUp': return 'up';
    case 'ArrowDown': return 'down';
    case 'ArrowLeft': return 'left';
    case 'ArrowRight': return 'right';
    case 'Enter':
    case ' ':
      return 'ok';
    case 'Escape':
    case 'Backspace':
    case 'GoBack':
      return 'back';
    case 'Home': return 'topMenu';
    case 'ContextMenu': return 'popupMenu';
    case 'ColorF0Red': return 'red';
    case 'ColorF1Green': return 'green';
    case 'ColorF2Yellow': return 'yellow';
    case 'ColorF3Blue': return 'blue';
    case 'MediaPlayPause':
    case 'MediaPlay':
      return 'play';
    case 'MediaPause': return 'pause';
    case 'MediaStop': return 'stop';
    case 'MediaFastForward':
    case 'MediaTrackNext': return 'next';
    case 'MediaRewind':
    case 'MediaTrackPrevious': return 'previous';
    case '0': case '1': case '2': case '3': case '4':
    case '5': case '6': case '7': case '8': case '9':
      return `digit${key}` as DiscKey;
    default:
      return null;
  }
}

/** Map a TV remote `eventType` (tvOS Siri Remote / Android TV D-pad) to a normalized DiscKey. */
export function mapRemoteKey(eventType: string): DiscKey | null {
  switch (eventType) {
    case 'up':
    case 'swipeUp':
      return 'up';
    case 'down':
    case 'swipeDown':
      return 'down';
    case 'left':
    case 'swipeLeft':
      return 'left';
    case 'right':
    case 'swipeRight':
      return 'right';
    case 'select': return 'ok';
    case 'discMenu':
    case 'popupMenu': return 'popupMenu';
    case 'topMenu': return 'topMenu';
    case 'red': return 'red';
    case 'green': return 'green';
    case 'yellow': return 'yellow';
    case 'blue': return 'blue';
    case 'menu':
    case 'back':
      return 'back';
    case 'playPause':
    case 'play':
      return 'play';
    case 'pause': return 'pause';
    case 'stop': return 'stop';
    case 'fastForward':
    case 'next':
      return 'next';
    case 'rewind':
    case 'previous':
      return 'previous';
    case '0': case '1': case '2': case '3': case '4':
    case '5': case '6': case '7': case '8': case '9':
      return `digit${eventType}` as DiscKey;
    default:
      return null;
  }
}

/** Extract the numeric digit 0..9 from a `digitN` DiscKey, or null for non-digit keys. */
export function digitOfKey(key: DiscKey): number | null {
  if (key.length === 6 && key.startsWith('digit')) {
    const n = Number(key[5]);
    if (Number.isInteger(n) && n >= 0 && n <= 9) return n;
  }
  return null;
}

/** Find the enabled button whose authored DVD/HDMV `number` matches `digit`. */
export function buttonForDigit(scene: Pick<MenuScene, 'buttons'>, digit: number): MenuButton | undefined {
  return scene.buttons.find(button => !button.disabled && button.number === digit);
}

/**
 * Decide what a MenuScene does for a normalized DiscKey:
 * - Directional keys traverse `nextButton` locally with no round trip (and auto-activate when set).
 * - `ok` activates the focused button immediately.
 * - Number keys select the matching button by `number` (or forward the key if no button matches).
 * - `back` and all other DiscKeys forward to `onKey`.
 */
export function resolveSceneKey(
  scene: MenuScene,
  focus: string | undefined,
  key: DiscKey,
  nextFn: NextButtonFn = nextButton,
): SceneKeyResolution {
  const effectiveFocus = resolveInitialFocus(scene, focus);
  if (key === 'up' || key === 'down' || key === 'left' || key === 'right') {
    const nextId = nextFn(scene, effectiveFocus, key);
    if (!nextId || nextId === effectiveFocus) return { kind: 'noop' };
    const target = scene.buttons.find(b => b.id === nextId && !b.disabled);
    if (!target) return { kind: 'noop' };
    if (target.autoActivate) return { kind: 'activate', button: target, selectFirst: true };
    return { kind: 'select', button: target };
  }
  if (key === 'ok') {
    if (!effectiveFocus) return { kind: 'noop' };
    const target = scene.buttons.find(b => b.id === effectiveFocus && !b.disabled);
    if (!target) return { kind: 'noop' };
    return { kind: 'activate', button: target, selectFirst: false };
  }
  const digit = digitOfKey(key);
  if (digit !== null) {
    const target = buttonForDigit(scene, digit);
    if (!target) return { kind: 'key', key };
    const moved = target.id !== effectiveFocus;
    if (target.autoActivate) return { kind: 'activate', button: target, selectFirst: moved };
    return moved ? { kind: 'select', button: target } : { kind: 'noop' };
  }
  return { kind: 'key', key };
}
