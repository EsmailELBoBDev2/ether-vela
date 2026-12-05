import { expect, test } from 'bun:test';
import { isRowCardFrame, rowCardAspect } from '../src/resolve/row-presentation';
import { fill, holds, resolveDocument, type RNode } from '../src/resolve';
import type { Ctx, Env } from '../src/vocabulary';
import type { Card, Row } from '@vela/core';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import type { BoxNode } from '@vela/protocol/skin';

test('only supported row shapes override the skin aspect', () => {
  expect(['poster', 'landscape', 'square'].map(rowCardAspect)).toEqual(['2 / 3', '16 / 9', '1 / 1']);
  expect([undefined, '', 'round', 'unknown'].map(rowCardAspect)).toEqual([undefined, undefined, undefined, undefined]);
});

test('the frame can wrap an animated artwork layer, but decorative boxes keep their own ratio', () => {
  const style = { 'aspect-ratio': '2 / 3' };
  const frame: BoxNode = {
    type: 'box', style,
    children: [{ type: 'box', children: [{ type: 'image', src: '{card.poster}' }] }],
  };
  expect(isRowCardFrame(frame, style)).toBe(true);
  expect(isRowCardFrame(frame, {})).toBe(false);
  expect(isRowCardFrame({ ...frame, children: [{ type: 'image', src: '{card.logo}' }] }, style)).toBe(false);
});

test('Home and Recommended shelves use landscape stills for episodes unless presentation is declared', () => {
  const document = resolveDocument({
    ...cinematicDoc,
    routes: { ...cinematicDoc.routes, home: { type: 'use', template: 'velaRow' }, library: { type: 'use', template: 'velaLibraryRow' } },
  }, 1440);
  const env = { flags: [] } as unknown as Env;
  const episode = { kind: 'episode', progressSeconds: 0, poster: 'poster.jpg', backdrop: 'still.jpg' } as Card;
  const movie = { ...episode, kind: 'movie' } as Card;
  function artwork(root: RNode, items: Card[], card?: Row['card'], layout: Row['layout'] = 'standard') {
    const ctx = { index: 0, card: items[0], row: { items, card, layout } as Row } satisfies Ctx;
    const aspects: string[] = [];
    const sources: string[] = [];
    function visit(node: RNode) {
      if (!holds(node.when, ctx, env)) return;
      if (node.kind === 'repeat' && node.over === 'row.items') visit(node.item);
      if (node.kind === 'box') {
        const aspect = node.base.style['aspect-ratio'];
        if (aspect) aspects.push(fill(aspect, ctx, env));
        node.children.forEach(visit);
      }
      if (node.kind === 'image') sources.push(fill(node.src, ctx, env));
    }
    visit(root);
    return { aspects, sources };
  }

  for (const route of [document.routes.home!, document.routes.library!]) {
    expect(artwork(route, [episode])).toEqual({ aspects: ['16 / 9'], sources: ['still.jpg'] });
    expect(artwork(route, [episode, { ...movie, progressSeconds: 20 }])).toEqual({ aspects: ['16 / 9'], sources: ['still.jpg'] });
    expect(artwork(route, [episode, movie])).toEqual({ aspects: ['2 / 3'], sources: ['poster.jpg'] });
    expect(artwork(route, [episode], 'poster')).toEqual({ aspects: ['2 / 3'], sources: ['poster.jpg'] });
  }
  expect(artwork(document.routes.library!, [episode], undefined, 'tiles')).toEqual({ aspects: ['1 / 1'], sources: ['poster.jpg'] });
});
