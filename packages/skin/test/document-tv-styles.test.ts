import { afterEach, expect, test } from 'bun:test';
import type { Node, SkinDocument } from '@vela/protocol/skin';
import mochi from '@vela/protocol/fixtures/skins/mochi/document';
import { resolveDocument } from '../src/resolve';
import { tvPixelScale } from '../src/tv-pixel-scale';

import { isTvFormFactor, setTvHostFacts } from '../src/tv-focus';

// A library route with a `tv` style, resolved as the app resolves documents (vela.tsx).
const library = mochi.routes!.library as Node & { tv?: Record<string, string> };
const doc = { ...mochi, routes: { ...mochi.routes, library: { ...library, tv: { opacity: '0.5' } } } } as SkinDocument;
const opacity = () => (resolveDocument(doc, 1920, 'en', undefined, { tv: isTvFormFactor() }).routes.library as { base: { style: { opacity?: unknown } } }).base.style.opacity;

afterEach(() => setTvHostFacts({ tvFocus: 'none', tvKeyboard: false }));

test('a ten-foot web host resolves a document\'s tv styles', () => {
  setTvHostFacts({ tvFocus: 'none', tvFormFactor: true, tvKeyboard: false });
  expect(opacity()).toBe('0.5');
});

test('a native TV build resolves them too', () => {
  setTvHostFacts({ tvFocus: 'guided', tvKeyboard: true });
  expect(opacity()).toBe('0.5');
});

test('an ordinary desktop browser does not, even at 1920 wide', () => {
  setTvHostFacts({ tvFocus: 'none', tvKeyboard: false });
  expect(opacity()).toBeUndefined();
});

test('a TV keeps the desktop breakpoints as its logical window and CSS width shrink', () => {
  const tree: Node = {
    type: 'box',
    style: { 'flex-direction': 'column' },
    small: { display: 'none' },
    wide: { 'flex-direction': 'row' },
    below: { 1150: { padding: '4px' } },
    tv: { gap: '20px' },
  };
  const skin = { ...mochi, slots: { ...mochi.slots, shell: tree } } as SkinDocument;
  for (const [width, height] of [[1920, 1080], [960, 540]]) {
    for (const size of ['small', 'normal', 'large'] as const) {
      const cssWidth = width / tvPixelScale(width, height, size);
      for (const available of [width, cssWidth]) {
        const { shell } = resolveDocument(skin, available, 'en', undefined, { tv: true });
        expect(shell?.base.style['flex-direction']).toBe('row');
        expect(shell?.base.style.display).toBeUndefined();
        expect(shell?.base.style.padding).toBeUndefined();
        expect(shell?.base.style.gap).toBe('20px');
      }
    }
  }
  const narrow = resolveDocument(skin, 500).shell;
  expect(narrow?.base.style.display).toBe('none');
  expect(narrow?.base.style.padding).toBe('4px');
});
