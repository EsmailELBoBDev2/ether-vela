// Both desktop shells place their native video at the picture's rectangle, which moves into the Up Next
// inset and back; the Windows WebView2 bridge receives the same bounds the Electron one does.
import { afterEach, expect, test } from 'bun:test';
import type { PlaybackPlan } from '@vela/player-api';
import { createWindowsPlayerHost } from '../src/windows/host';

const saved = ['window', 'document', 'ResizeObserver'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

type Rect = { x: number; y: number; width: number; height: number };
function page(shell: 'electron' | 'windows') {
  const sent: { kind: string; bounds?: object; props?: { attachmentKey?: string; earliestEnd?: number } }[] = [];
  const bridge = { version: 1, postMessage: (message: { kind: string }) => sent.push(message), addEventListener() {}, removeEventListener() {} };
  const doc = { head: { appendChild() {} }, createElement: () => ({ textContent: '', remove() {} }), addEventListener() {}, removeEventListener() {} };
  const host = shell === 'electron' ? { __VELA_NATIVE_PLAYER__: bridge } : { __VELA_WINDOWS__: { version: 1 }, chrome: { webview: bridge } };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { ...host, devicePixelRatio: 1.5, addEventListener() {}, removeEventListener() {} } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  let resized = () => {};
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class { constructor(callback: () => void) { resized = callback; } observe() {} disconnect() {} } });
  let rect: Rect = { x: 0, y: 0, width: 1280, height: 720 };
  const style = { getPropertyValue: () => '', getPropertyPriority: () => '', setProperty() {} };
  const node = { style, parentElement: null, closest: () => null, getBoundingClientRect: () => rect } as unknown as HTMLElement;
  const move = (next: Rect) => { rect = next; resized(); };
  const latest = () => sent.filter(message => message.kind === 'bounds').at(-1)?.bounds;
  return { node, sent, move, latest };
}

test('a native seek names the replacement HLS attachment and the title EOF boundary', () => {
  const { node, sent } = page('windows');
  const path = { id: 'remux', url: 'https://media.example/old.m3u8', timelineOriginSeconds: 0 };
  const plan = { sessionId: 'one', sourceGeneration: 1, seekGeneration: 1, durationSeconds: 9300,
    selectedPathId: path.id, paths: [path] } as PlaybackPlan;
  const host = createWindowsPlayerHost(node, { plan });
  try {
    const first = sent.find(message => message.kind === 'mount')?.props;
    expect(first?.attachmentKey).toBeDefined();
    expect(first?.earliestEnd).toBe(9298);
    host.update({ plan: { ...plan, seekGeneration: 2 } });
    expect(sent.filter(message => message.kind === 'update').at(-1)?.props?.attachmentKey).toBe(first?.attachmentKey);
    const restarted = { ...path, url: 'https://media.example/new.m3u8', timelineOriginSeconds: 28.11 };
    host.update({ plan: { ...plan, seekGeneration: 3, paths: [restarted] as PlaybackPlan['paths'] } });
    const replaced = sent.filter(message => message.kind === 'update').at(-1)?.props;
    expect(replaced?.attachmentKey).toBeDefined();
    expect(replaced?.attachmentKey).not.toBe(first?.attachmentKey);
    expect(replaced?.earliestEnd).toBe(first?.earliestEnd);
  } finally {
    host.dispose();
  }
});

for (const shell of ['electron', 'windows'] as const) {
  test(`the ${shell} bridge receives the picture's bounds at mount, through the inset animation and back, and none after dispose`, async () => {
    const { node, sent, move, latest } = page(shell);
    const host = createWindowsPlayerHost(node, {});
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(sent.some(message => message.kind === 'mount')).toBe(true);
    expect(latest()).toEqual({ x: 0, y: 0, width: 1280, height: 720, scaleFactor: 1.5 });
    move({ x: 400, y: 100, width: 800, height: 450 });
    expect(latest()).toEqual({ x: 400, y: 100, width: 800, height: 450, scaleFactor: 1.5 });
    move({ x: 860, y: 80, width: 360, height: 202.5 });
    expect(latest()).toEqual({ x: 860, y: 80, width: 360, height: 202.5, scaleFactor: 1.5 });
    move({ x: 0, y: 0, width: 1280, height: 720 });
    expect(latest()).toEqual({ x: 0, y: 0, width: 1280, height: 720, scaleFactor: 1.5 });
    host.dispose();
    const after = sent.length;
    move({ x: 10, y: 10, width: 100, height: 100 });
    expect(sent.slice(after).some(message => message.kind === 'bounds')).toBe(false);
    expect(sent.at(-1)?.kind).toBe('dispose');
  });
}
