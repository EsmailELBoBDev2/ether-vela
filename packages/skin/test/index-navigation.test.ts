import { expect, test } from 'bun:test';
import index from '@vela/protocol/fixtures/skins/index/document';
import { resolveDocument } from '../src/resolve';

test('Index wraps wide rail labels and keeps phone labels in a horizontal scroll strip', () => {
  for (const [width, compact] of [[390, true], [1200, false], [1920, false]] as const) {
    const shell = resolveDocument(index, width).shell!;
    if (shell.kind !== 'box') throw new Error('Expected the Index shell');
    const rail = shell.children[0]!;
    if (rail.kind !== 'box') throw new Error('Expected the Index rail');
    const libraries = rail.children[1]!;
    if (libraries.kind !== 'box') throw new Error('Expected library navigation');
    const destinations = libraries.children[0]!;
    if (destinations.kind !== 'repeat') throw new Error('Expected library destinations');

    expect(libraries.base.style['flex-direction']).toBe(compact ? 'row' : 'column');
    if (compact) {
      expect(destinations.item.base.style['white-space']).toBe('nowrap');
      expect(libraries.base.style['overflow-x']).toBe('auto');
    } else {
      expect(destinations.item.base.style['white-space']).toBeUndefined();
      expect(rail.base.style.width).toBe('clamp(180px, calc(17vw - 24px), 248px)');
      expect(rail.base.style['overflow-y']).toBe('auto');
    }
  }
});
