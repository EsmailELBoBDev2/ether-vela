import { expect, test } from 'bun:test';
import { cinematicDoc } from '../../protocol/fixtures/skins/cinematic';
import { resolveDocument, type RNode } from '../src/resolve';

function* descendants(node: RNode): Generator<RNode> {
  yield node;
  if (node.kind === 'box') {
    for (const child of node.children) yield* descendants(child);
  } else if (node.kind === 'repeat') {
    yield* descendants(node.item);
  }
}

test('Cinematic destinations keep their marker mounted and hide it during keyboard or remote focus', () => {
  const shell = resolveDocument(cinematicDoc, 1440).shell!;
  const nodes = [...descendants(shell)];
  for (const id of ['nav-Home', 'nav-more']) {
    const tab = nodes.find(node => node.testId === id);
    expect(tab?.kind).toBe('box');
    if (tab?.kind !== 'box') throw new Error(`Missing navigation item ${id}`);
    expect(tab.group).toBe(true);
    expect(tab.base.focus?.['background-color']).toBeDefined();
    expect(tab.base.focus?.['box-shadow']).toBeUndefined();
    expect(tab.base.focus?.outline).toBe('none');
    expect(tab.base.focus?.['background-color']).not.toEqual(tab.base.hover?.['background-color']);

    const marker = tab.children.find(child => child.base.groupFocus?.opacity === '0');
    expect(marker?.when).toEqual(tab.a11y?.current);
    expect(marker?.base.style.opacity).toBeUndefined();
  }
});
