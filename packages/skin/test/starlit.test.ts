import { expect, test } from 'bun:test';
import { destinationIcons } from '@vela/protocol/fixtures/skins/starlit/shell';
import { collection } from '../src/vocabulary';
import starlit from '@vela/protocol/fixtures/skins/starlit/document';
import type { BoxNode, RepeatNode } from '@vela/protocol/skin';
import { conditionsHold } from '../src/resolve';
import type { Ctx, Env } from '../src/vocabulary';

test('Starlit promotes networks then collections without duplicating other Home shelves', () => {
  const home = starlit.slots.home as BoxNode;
  const shelves = home.children!.flatMap(node => node.type === 'box' ? node.children ?? [] : [])
    .filter((node): node is RepeatNode => node.type === 'repeat' && node.over === 'home.rows');
  const rows = [
    { id: 'movies', role: 'movie', items: [{}] },
    { id: 'series', role: 'collection', items: [{}] },
    { id: 'networks', role: 'collection', items: [{ network: true }] },
    { id: 'surface', items: [] },
  ];
  expect(shelves.flatMap(node => rows.filter(row =>
    conditionsHold(node.when, { index: 0, row } as Ctx, {} as Env)).map(row => row.id)))
    .toEqual(['networks', 'series', 'movies', 'surface']);
});

test('Starlit keeps the brand colour and a static white outline on lite and reduced motion', () => {
  const tile = starlit.templates.velaNetworkTile;
  const art = tile.children!.find(node => node.testId === 'network-art-{card.id}')!;
  const ctx = { index: 0, card: { logo: 'logo', networkLogoIsWordmark: true, accent: '#243b67' } } as Ctx;
  for (const env of [{ lite: true }, { still: true }, { lite: false, still: false }]) {
    const state = art.states!.find(layer => conditionsHold(layer.when, ctx, env as Env))!;
    expect(state.style['background-color']).toBe('{card.networkSurface}');
    expect(state.groupFocus?.outline).toBe('3px solid $ui.ink');
    if (env.lite || env.still) {
      expect(state.style.transition).toBe('none');
      expect(state.groupFocus?.scale).toBeUndefined();
      expect(state.groupFocus?.['box-shadow']).toBeUndefined();
    } else {
      expect(state.groupFocus?.scale).toBe('1.04');
      expect(state.groupFocus?.translate).toBe('0px -3px');
    }
  }
});

test('Starlit chooses one destination icon and distinguishes music from shows', () => {
  const env = { navigation: [
    { id: '1', name: 'Music', kind: 'shows', backdrop: '', media: 'music' },
    { id: '2', name: 'Series', kind: 'shows', backdrop: '', media: 'video' },
    { id: '3', name: 'TV', kind: 'shows', backdrop: '' },
  ] } as Env;
  const icons = destinationIcons(22);
  const visible = collection('nav.destinations', { index: 0 }, env, 10)
    .map(ctx => icons.filter(icon => conditionsHold(icon.when, ctx, env)));
  expect(visible.map(group => group.length)).toEqual([1, 1, 1]);
  expect(visible[0]).not.toEqual(visible[1]);
  expect(visible[1]).toEqual(visible[2]);
});
