// The desktop shells composite their native video beneath the page while it plays; the shared skin
// reads that fact (not the platform) to keep the picture's rectangle open (issue #104).
import { afterEach, expect, test } from 'bun:test';
import { createWindowsPlayerHost, onVideoBeneathPage } from '../src/windows/host';

const saved = ['window', 'document', 'ResizeObserver'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

function windowsPage() {
  const listeners = new Set<(event: { data: object }) => void>();
  let id = '';
  const bridge = { version: 1, postMessage: (message: { kind: string; id: string }) => { if (message.kind === 'mount') id = message.id; }, addEventListener: (_: string, l: (event: { data: object }) => void) => listeners.add(l), removeEventListener() {} };
  const doc = { head: { appendChild() {} }, createElement: () => ({ textContent: '', remove() {} }), addEventListener() {}, removeEventListener() {} };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { __VELA_WINDOWS__: { version: 1 }, chrome: { webview: bridge }, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc });
  Object.defineProperty(globalThis, 'ResizeObserver', { configurable: true, value: class { observe() {} disconnect() {} } });
  const style = { getPropertyValue: () => '', getPropertyPriority: () => '', setProperty() {} };
  const node = { style, parentElement: null, closest: () => ({}), getBoundingClientRect: () => ({ x: 0, y: 0, width: 1280, height: 720 }) } as unknown as HTMLElement;
  const emit = (event: string) => { for (const l of listeners) l({ data: { kind: 'event', id, event } }); };
  return { node, emit };
}

test('video is beneath the page while the native host plays, and not after a browser fallback or dispose', () => {
  const seen: boolean[] = [];
  const unsubscribe = onVideoBeneathPage(on => seen.push(on));
  const { node, emit } = windowsPage();
  const browser = { update() {}, dispose() {} };
  const host = createWindowsPlayerHost(node, {}, () => browser);
  expect(seen).toEqual([false, true]);
  emit('fallback');
  expect(seen).toEqual([false, true, false]);
  host.dispose();
  expect(seen).toEqual([false, true, false]);

  createWindowsPlayerHost(node, {}).dispose();
  expect(seen).toEqual([false, true, false, true, false]);
  unsubscribe();
});

test('the fact follows the latest native mount: the older one closing first leaves it true until the latest closes', () => {
  const seen: boolean[] = [];
  const unsubscribe = onVideoBeneathPage(on => seen.push(on));
  const { node } = windowsPage();
  const a = createWindowsPlayerHost(node, {});
  const b = createWindowsPlayerHost(node, {});
  expect(seen).toEqual([false, true]);
  a.dispose();
  expect(seen).toEqual([false, true]);
  b.dispose();
  expect(seen).toEqual([false, true, false]);
  unsubscribe();
});

test('the fact follows the latest native mount: an earlier one closing afterwards changes nothing', () => {
  const seen: boolean[] = [];
  const unsubscribe = onVideoBeneathPage(on => seen.push(on));
  const { node } = windowsPage();
  const a = createWindowsPlayerHost(node, {});
  const b = createWindowsPlayerHost(node, {});
  expect(seen).toEqual([false, true]);
  b.dispose();
  expect(seen).toEqual([false, true, false]);
  a.dispose();
  expect(seen).toEqual([false, true, false]);
  unsubscribe();
});
