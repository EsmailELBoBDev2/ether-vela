import { expect, test } from 'bun:test';
import type { Node } from '../../protocol/skin';
import kids from '../../protocol/fixtures/skins/kids/document';
import { pagerEnds, pagerStep } from '../src/pager-book';
import { relatedRow, row } from '../src/resolve/vela-base/cards';

function collect(node: Node, predicate: (candidate: Node) => boolean): Node[] {
  const found = predicate(node) ? [node] : [];
  if (node.type === 'box') for (const child of node.children ?? []) found.push(...collect(child, predicate));
  if (node.type === 'repeat') found.push(...collect(node.item, predicate));
  return found;
}

test('paged Vela shelves provide scroll regions and previous/next controls', () => {
  expect(collect(row, candidate => candidate.type === 'box' && !!candidate.pager)).toHaveLength(2);
  expect(collect(row, candidate => candidate.type === 'box' && candidate.press?.action === 'pagePrev')).toHaveLength(1);
  expect(collect(row, candidate => candidate.type === 'box' && candidate.press?.action === 'pageNext')).toHaveLength(1);
  expect(collect(relatedRow, candidate => candidate.type === 'box' && !!candidate.pager)).toHaveLength(0);
});

test('the Kids row keeps the shared pager contract in its custom presentation', () => {
  const kidsRow = kids.templates?.row;
  expect(kidsRow).toBeDefined();
  expect(collect(kidsRow!, candidate => candidate.type === 'box' && !!candidate.pager)).toHaveLength(1);
  expect(collect(kidsRow!, candidate => candidate.type === 'box' && candidate.press?.action === 'pagePrev')).toHaveLength(1);
  expect(collect(kidsRow!, candidate => candidate.type === 'box' && candidate.press?.action === 'pageNext')).toHaveLength(1);
});

test('a page advances by a viewport, with room for insets and a peek when requested', () => {
  expect(pagerStep(900)).toBe(900);
  expect(pagerStep(900, 48, 24)).toBe(780);
  expect(pagerStep(190, 12)).toBe(200);
});

test('pager ends account for fitting content and fractional scroll offsets', () => {
  expect(pagerEnds(0, 800, 700)).toEqual({ atStart: true, atEnd: true });
  expect(pagerEnds(0.75, 800, 1600)).toEqual({ atStart: true, atEnd: false });
  expect(pagerEnds(400, 800, 1600)).toEqual({ atStart: false, atEnd: false });
  expect(pagerEnds(799.5, 800, 1600)).toEqual({ atStart: false, atEnd: true });
});
