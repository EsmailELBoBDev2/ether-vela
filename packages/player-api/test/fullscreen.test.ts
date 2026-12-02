import { expect, test } from 'bun:test';
import { fullscreenHost } from '../src/fullscreen';

test('element toggles follow external exits and never latch a rejected request', async () => {
  const descriptors = Object.fromEntries(['window', 'document'].map(key =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  let current: object | null = null;
  let reject = true;
  const target = { async requestFullscreen() {
    if (reject) throw new Error('User activation required');
    current = target;
  } } as unknown as HTMLElement;
  const document = {
    documentElement: target,
    fullscreenEnabled: true,
    get fullscreenElement() { return current; },
    async exitFullscreen() { current = null; },
  };
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
    const host = fullscreenHost()!;
    await expect(host.toggle()).rejects.toThrow('User activation required');
    expect(host.getActive()).toBe(false);
    reject = false;
    await host.toggle();
    expect(host.getActive()).toBe(true);
    current = null; // The browser exits fullscreen outside the app.
    expect(host.getActive()).toBe(false);
    await host.toggle();
    expect(host.getActive()).toBe(true);
    await host.toggle();
    expect(host.getActive()).toBe(false);
  } finally {
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
