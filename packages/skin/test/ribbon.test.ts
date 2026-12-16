import { expect, test } from 'bun:test';
import ribbon from '@vela/protocol/fixtures/skins/ribbon/document';
import { holds, resolveDocument, type RNode } from '../src/resolve';
import type { Ctx, Env } from '../src/vocabulary';

function nodes(node: RNode): RNode[] {
  if (node.kind === 'repeat') return [node, ...nodes(node.item)];
  return node.kind === 'box' ? [node, ...node.children.flatMap(nodes)] : [node];
}

const doc = resolveDocument(ribbon, 1920);
test('a 1920px web window keeps top links while a TV gets a focus-expanding rail', () => {
  const rail = nodes(doc.shell!).find(n => n.testId === 'ribbon-rail');
  if (rail?.kind !== 'box') throw new Error('Missing TV navigation');
  const visible = (isTV: boolean) => holds(rail.when, { index: 0 }, { viewer: 'Demo', tv: true, isTV } as Env);
  expect(visible(false)).toBe(false);
  expect(visible(true)).toBe(true);
  expect(rail.focusWithin).toBe(true);
  expect(parseInt(String(rail.base.focus?.width))).toBeGreaterThan(parseInt(String(rail.base.style.width)));
});

test('Ribbon previews respect the row, motion preference and lite tier', () => {
  const previews = nodes(doc.routes.home!).filter(n => n.kind === 'widget' && n.widget === 'cardPreview');
  expect(previews.length).toBeGreaterThan(0);
  for (const preview of previews) {
    const enabled = (previewOnFocus: boolean, lite: boolean, still: boolean) =>
      holds(preview.when, { row: { previewOnFocus }, index: 0 } as Ctx, { lite, still } as Env);
    expect(enabled(true, false, false)).toBe(true);
    expect(enabled(false, false, false)).toBe(false);
    expect(enabled(true, true, false)).toBe(false);
    expect(enabled(true, false, true)).toBe(false);
  }
});

test('TV library icons follow media and kind, with exactly one fallback for unknown libraries', () => {
  const library = nodes(doc.shell!).find(n => n.kind === 'box' && n.press?.action === 'library'
    && n.children.some(child => child.kind === 'icon'));
  if (library?.kind !== 'box') throw new Error('Missing TV library link');
  const symbols = (kind: string, media?: string) => library.children.flatMap(n =>
    n.kind === 'icon' && holds(n.when, { index: 0, dest: { kind, media } } as Ctx, {} as Env) ? [n.symbol] : []);
  expect(symbols('shows', 'video')).toEqual(['tv']);
  expect(symbols('calendar')).toEqual(['calendar']);
  expect(symbols('screen')).toEqual(['tiles']);
  expect(symbols('movies', 'music')).toEqual(['album']);
  expect(symbols('library', 'book')).toEqual(['lyrics']);
  expect(symbols('library', 'audiobook')).toEqual(['speaker']);
  expect(symbols('library', 'photo')).toEqual(['grid']);
  expect(symbols('library', 'podcast')).toEqual(['artist']);
  expect(symbols('unknown')).toEqual(['library']);
});
