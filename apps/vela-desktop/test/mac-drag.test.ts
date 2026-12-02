import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';

const preload = await Bun.file(new URL('../preload.js', import.meta.url)).text();

function navigation(top: number, bottom: number, width = 400) {
  const attributes = new Set<string>();
  return {
    getBoundingClientRect: () => ({ top, bottom, width }),
    toggleAttribute(name: string, present: boolean) {
      if (present) attributes.add(name);
      else attributes.delete(name);
    },
    isTopBar: () => attributes.has('data-vela-mac-topbar'),
  };
}

function fixture(pathname: string) {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), {
    createElement: () => ({ textContent: '' }),
    head: { appendChild() {} },
    fullscreenElement: null as object | null,
    querySelectorAll: () => bars,
    body: {
      classList: {
        contains: (name: string) => classes.has(name),
        toggle(name: string, present: boolean) {
          if (present) classes.add(name);
          else classes.delete(name);
        },
      },
    },
  });
  const classes = new Set<string>();
  const bars: ReturnType<typeof navigation>[] = [];
  const location = { pathname };
  const frames: (() => void)[] = [];
  let mutate = () => {};
  runInNewContext(preload, {
    require: () => ({
      contextBridge: { exposeInMainWorld() {} },
      ipcRenderer: { on() {}, sendSync: () => ({}) },
    }),
    process: { platform: 'darwin' },
    window, document, location,
    MutationObserver: class {
      constructor(callback: () => void) { mutate = callback; }
      observe() {}
    },
    requestAnimationFrame: (callback: () => void) => frames.push(callback),
  });
  window.dispatchEvent(new Event('DOMContentLoaded'));
  return {
    classes, bars, document, location, window, mutate,
    flush: () => frames.splice(0).forEach(callback => callback()),
    hasStrip: () => classes.has('vela-drag-strip'),
  };
}

test('the fallback strip follows the visible top navigation as it mounts and unmounts', () => {
  const f = fixture('/vela/connect');
  const hidden = navigation(0, 0, 0);
  const dock = navigation(700, 750);
  f.bars.push(hidden, dock);
  f.flush();
  expect(f.hasStrip()).toBe(true);
  expect(hidden.isTopBar()).toBe(false);
  expect(dock.isTopBar()).toBe(false);

  const bar = navigation(0, 60);
  f.bars.push(bar);
  f.mutate();
  f.flush();
  expect(f.hasStrip()).toBe(false);
  expect(bar.isTopBar()).toBe(true);

  f.bars.pop();
  f.mutate();
  f.flush();
  expect(f.hasStrip()).toBe(true);
});

test('the watch route and both kinds of fullscreen disable the strip and top-bar drag', () => {
  const f = fixture('/vela/watch/123');
  const bar = navigation(0, 60);
  f.bars.push(bar);
  f.flush();
  expect(f.hasStrip()).toBe(false);
  expect(bar.isTopBar()).toBe(false);
  expect(f.classes.has('vela-nodrag')).toBe(true);

  f.location.pathname = '/vela/sign-in';
  f.window.dispatchEvent(new Event('popstate'));
  f.flush();
  expect(bar.isTopBar()).toBe(true);
  expect(f.classes.has('vela-nodrag')).toBe(false);

  f.classes.add('vela-fullscreen');
  f.window.dispatchEvent(new Event('resize'));
  f.flush();
  expect(f.hasStrip()).toBe(false);
  expect(bar.isTopBar()).toBe(false);

  f.classes.delete('vela-fullscreen');
  f.bars.pop();
  f.document.fullscreenElement = {};
  f.document.dispatchEvent(new Event('fullscreenchange'));
  f.flush();
  expect(f.hasStrip()).toBe(false);
  expect(f.classes.has('vela-nodrag')).toBe(true);

  f.document.fullscreenElement = null;
  f.document.dispatchEvent(new Event('fullscreenchange'));
  f.flush();
  expect(f.hasStrip()).toBe(true);
  expect(f.classes.has('vela-nodrag')).toBe(false);
});
