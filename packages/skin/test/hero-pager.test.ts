import { expect, mock, test } from 'bun:test';
import { isHeroControl, isHeroSegment, isPointerRow } from '../src/hero-pager';

mock.module('react-native', () => ({ Platform: { OS: 'web' } }));
const { resolveDocument } = await import('../src/resolve');
const { default: prism } = await import('@vela/protocol/fixtures/skins/prism/document');
type RNode = import('../src/resolve').RNode;
type Box = Extract<RNode, { kind: 'box' }>;

test('only a per-title pickHero is a segment; previous, next and pause still drive the rotation', () => {
  expect(isHeroSegment('pickHero', '2', 2, true)).toBe(true);
  // Next, drawn inside the title on show, names another title than its own item.
  expect(isHeroSegment('pickHero', '3', 2, true)).toBe(false);
  expect(isHeroSegment('pickHero', '2', 2, false)).toBe(false);
  expect(isHeroSegment('select', '2', 2, true)).toBe(false);
  expect(isHeroControl('pickHero', '3')).toBe(true);
  expect(isHeroControl('toggle', 'hero-paused')).toBe(true);
  expect(isHeroControl('toggle', 'menu')).toBe(false);
});

test("Prism's dots are a pointer row; its shelves and actions are not", () => {
  const rows: Box[] = [];
  const visit = (node: RNode | undefined): void => {
    if (node?.kind === 'repeat') visit(node.item);
    if (node?.kind !== 'box') return;
    if (node.base.style['overflow-x'] === 'auto') rows.push(node);
    node.children.forEach(visit);
  };
  visit(resolveDocument(prism, 1920, 'en').routes.home);
  expect(rows.filter(isPointerRow).map(row => row.pager)).toEqual([undefined]);
  expect(rows.filter(row => !isPointerRow(row)).length).toBeGreaterThan(0);
  expect(rows.filter(row => row.pager).some(isPointerRow)).toBe(false);
});
