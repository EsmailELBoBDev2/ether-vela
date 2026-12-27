import { expect, mock, test } from 'bun:test';
import { collectionPageBounds } from '../src/collection/contract';
import type { RNode } from '../src/resolve';
import type { Ctx, Env } from '../src/vocabulary';

// @ts-expect-error React Native Web does not ship declarations.
const native = await import('react-native-web');
mock.module('react-native', () => ({ ...native, Platform: { OS: 'android', isTV: true } }));
mock.module('expo-asset', () => ({ Asset: {} }));
mock.module('expo-font', () => ({}));
mock.module('react-native-reanimated', () => ({ default: {}, cubicBezier: () => {}, Easing: { cubicBezier: () => {} } }));



const { compileCollectionCard } = await import('../src/collection/compile');
const { resolveDocument } = await import('../src/resolve');

const skins = ['broadcast', 'cinematic', 'gallery', 'hubline', 'index', 'jellytwin', 'kids',
  'latenight', 'lounge', 'marquee', 'mochi', 'prism', 'ribbon', 'starlit'];
const cardSources = new Set(['row.items', 'library.items', 'detail.episodes', 'live.channels', 'live.favorites']);

function visit(node: RNode | undefined, draw: (node: Extract<RNode, { kind: 'repeat' }>) => void): void {
  if (!node) return;
  if (node.kind === 'repeat') {
    if (cardSources.has(node.over)) draw(node);
    else visit(node.item, draw);
  } else if (node.kind === 'box') {
    for (const child of node.children) visit(child, draw);
  }
}

test.each(skins)('%s collection templates report unsupported drawing features', async id => {
  const module = await import(id === 'cinematic' ? '@vela/protocol/fixtures/skins/cinematic' : `@vela/protocol/fixtures/skins/${id}/document`);
  const fallbacks = new Set<string>();
  let count = 0;
  for (const width of [390, 960, 1920]) {
    const { routes } = resolveDocument(module.cinematicDoc ?? module.default, width);
    for (const route of ['home', 'library', 'title', 'live'] as const) {
      visit(routes[route], node => {
        const compiler = compileCollectionCard(node.item);
        if ('unsupported' in compiler) fallbacks.add(`${route}/${node.over}: ${compiler.unsupported}`);
        count++;
      });
    }
  }
  expect(count).toBeGreaterThan(0);
  expect([...fallbacks].sort()).toEqual([]);
});

test('binds progress and focus without recompiling the template', async () => {
  const { cinematicDoc } = await import('@vela/protocol/fixtures/skins/cinematic');
  const { routes } = resolveDocument(cinematicDoc, 1920);
  const items: RNode[] = [];
  visit(routes.library, node => { if (node.over === 'library.items') items.push(node.item); });
  const compiler = compileCollectionCard(items[0]!);
  expect(compileCollectionCard(items[0]!)).toBe(compiler);
  if ('unsupported' in compiler) throw Error(compiler.unsupported);
  const context = { index: 0, card: { id: 'one', kind: 'movie', name: 'One', poster: '/art',
    progressSeconds: 30, durationSeconds: 100, contextParts: [] } } as Ctx;
  const drawing = compiler.bind('one', context, { route: 'library', tv: true } as Env, {
    viewport: { width: 1920, height: 1080, insets: { top: 0, bottom: 0, left: 0, right: 0 } },
    image: uri => ({ uri }),
  });
  expect(drawing.rest.some(command => command.kind === 'image' && command.uri === '/art')).toBe(true);
  expect(drawing.rest.some(command => command.style.width === '30%')).toBe(true);
  expect(drawing.focused).toBeDefined();
});

test('range requests align to pages and stop at the real end', () => {
  expect(collectionPageBounds(51, 23, 60)).toEqual([
    { start: 0, end: 24 }, { start: 24, end: 48 }, { start: 48, end: 51 },
  ]);
  expect(collectionPageBounds(51, 12, 12)).toEqual([]);
});
