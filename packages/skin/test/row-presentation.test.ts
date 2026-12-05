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

test('only TV recommendations default standard episode progress shelves to landscape stills', () => {
  const document = resolveDocument({
    ...cinematicDoc,
    routes: { ...cinematicDoc.routes, home: { type: 'use', template: 'velaRow' }, live: { type: 'use', template: 'velaLibraryRow' } },
  }, 1440);
  const episode = { kind: 'episode', poster: 'poster.jpg', backdrop: 'still.jpg' } as Card;
  const row = { items: [episode], layout: 'standard', purpose: 'nextUp' } as Row;
  const library = { kind: 'shows', view: 'recommended' };
  function artwork(overrides: Partial<Row> = {}, route = 'library', page = library) {
    const env = { flags: [], route, load: 'ready', library: { view: page.view, model: { kind: page.kind } } } as unknown as Env;
    const ctx = { index: 0, card: episode, row: { ...row, ...overrides } } satisfies Ctx;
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
    visit(route === 'home' ? document.routes.home! : document.routes.live!);
    return { aspects, sources };
  }

  const poster = { aspects: ['2 / 3'], sources: ['poster.jpg'] };
  const landscape = { aspects: ['16 / 9'], sources: ['still.jpg'] };
  expect(artwork()).toEqual(landscape);
  expect(artwork({ purpose: 'continue' })).toEqual(landscape);
  expect(artwork({}, 'home')).toEqual(poster);
  expect(artwork({}, 'library', { ...library, kind: 'movies' })).toEqual(poster);
  expect(artwork({}, 'library', { ...library, view: 'library' })).toEqual(poster);
  expect(artwork({ purpose: 'recentlyAdded' })).toEqual(poster);
  expect(artwork({ presentation: 'ranked' })).toEqual(poster);
  expect(artwork({ items: [episode, { ...episode, kind: 'movie' }] })).toEqual(poster);
  expect(artwork({ card: 'poster' })).toEqual(poster);
  expect(artwork({ layout: 'tiles' })).toEqual({ aspects: ['1 / 1'], sources: ['poster.jpg'] });
});
