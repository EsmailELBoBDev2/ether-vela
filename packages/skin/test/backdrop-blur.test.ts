import { expect, test } from 'bun:test';
import { blurSurfaceBackground, setBackdropBlurSupported, supportsBackdropBlur } from '../src/backdrop-blur';
import { resolveDocument, type RNode } from '../src/resolve';
import { velaBase } from '../src/resolve/base';

function stickyToolbar(node: RNode | undefined): RNode | undefined {
  if (!node) return;
  if (node.base.style.position === 'sticky') return node;
  if (node.kind === 'box') {
    for (const child of node.children) {
      const toolbar = stickyToolbar(child);
      if (toolbar) return toolbar;
    }
  }
}

test('the shared library toolbar keeps its veil with blur and uses solid page paint without blur', () => {
  const original = supportsBackdropBlur();
  const skin = { ...velaBase, ui: { ...velaBase.ui, page: '#123456' } };
  try {
    setBackdropBlurSupported(true);
    const glass = stickyToolbar(resolveDocument(skin, 1200).routes.library)?.base.style;
    expect(glass?.['background-color']).toBe('#123456f5');
    expect(glass?.['backdrop-filter']).toBe('blur(20px) saturate(1.3)');

    setBackdropBlurSupported(false);
    const solid = stickyToolbar(resolveDocument(skin, 1200).routes.library)?.base.style;
    expect(solid?.['background-color']).toBe('#123456');
  } finally {
    setBackdropBlurSupported(original);
  }
});

test('a blur-capable host keeps the skin’s translucent tint', () => {
  expect(blurSurfaceBackground('#111419f5', true)).toBe('#111419f5');
});

test('a host without blur paints popover colours at full opacity', () => {
  expect(blurSurfaceBackground('#111419f5', false)).toBe('#111419');
  expect(blurSurfaceBackground('rgba(18, 36, 168, 0.96)', false)).toBe('#1224a8');
});

test('the fallback preserves transparent wrappers and solid panels', () => {
  expect(blurSurfaceBackground('#1230', false)).toBe('#1230');
  expect(blurSurfaceBackground('transparent', false)).toBe('transparent');
  expect(blurSurfaceBackground('#123456', false)).toBe('#123456');
});
