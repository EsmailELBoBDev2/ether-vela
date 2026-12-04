import { expect, test } from 'bun:test';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import { copyColumn, heroPager } from '../src/resolve/vela-base/home';
import { holds, resolveDocument } from '../src/resolve';
import type { Env } from '../src/vocabulary';

test('header search folds hero copy before focus and accounts for the top inset', () => {
  for (const width of [390, 800, 1280]) {
    const node = resolveDocument({ ...cinematicDoc, routes: { home: copyColumn } }, width).routes.home!;
    if (node.kind !== 'box') throw Error('Expected hero column');
    const pager = resolveDocument({ ...cinematicDoc, routes: { home: heroPager } }, width).routes.home!;
    const env = { query: '', flags: ['focus-search-on-home'], small: width < 640,
      home: { hero: [{}, {}] } } as unknown as Env;
    const ctx = { index: 0 };
    const foldedHeight = `calc(${width < 640 ? 72 : 82}px + env(safe-area-inset-top))`;
    const height = () => node.states.find(state => holds(state.when, ctx, env))?.layer.style.height;
    expect(height()).toBe(foldedHeight);
    expect(holds(node.children[0]!.when, ctx, env)).toBe(false);
    env.flags = ['search-focused'];
    expect(height()).toBe(foldedHeight);
    expect(holds(node.children[0]!.when, ctx, env)).toBe(false);
    expect(holds(pager.when, ctx, env)).toBe(false);
    env.flags = [];
    expect(holds(node.children[0]!.when, ctx, env)).toBe(true);
    expect(holds(pager.when, ctx, env)).toBe(true);
    env.query = 'Fall';
    expect(height()).toBe(foldedHeight);
  }
});
