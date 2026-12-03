import { expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
const { attachFullscreen } = require('../fullscreen.js');

test('fullscreen follows settled window state through Escape, OS exit, and re-entry', () => {
  const contents = new EventEmitter();
  const changes: boolean[] = [];
  const states: boolean[] = [];
  let full = false;
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    isFullScreen: () => full,
    setFullScreen: (next: boolean) => changes.push(next),
    webContents: Object.assign(contents, { send: (name: string, value: boolean) => {
      expect(name).toBe('vela:fullscreen');
      states.push(value);
    } }),
  });
  const host = attachFullscreen(window);
  let prevented = 0;
  const escape = () => contents.emit('before-input-event', { preventDefault() { prevented++; } }, { type: 'keyDown', key: 'Escape' });
  const settle = (next: boolean) => {
    full = next;
    window.emit(next ? 'enter-full-screen' : 'leave-full-screen');
  };

  try {
    escape();
    expect(prevented).toBe(0);
    host.toggle();
    host.toggle();
    expect(changes).toEqual([true]);
    expect(states).toEqual([]);
    settle(true);
    escape();
    expect(prevented).toBe(1);
    settle(false);
    host.toggle();
    settle(true);
    settle(false); // The OS exits fullscreen, for example via the green window button.
    host.toggle();
    settle(true);
    expect(changes).toEqual([true, false, true, true]);
    expect(states).toEqual([true, false, true, false, true]);
  } finally {
    host.dispose();
  }
});
