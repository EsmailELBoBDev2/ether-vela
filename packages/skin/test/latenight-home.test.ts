import { expect, test } from 'bun:test';
import lateNight from '@vela/protocol/fixtures/skins/latenight/document';
import { holds, resolveDocument, type RNode } from '../src/resolve';
import type { Env } from '../src/vocabulary';

const doc = resolveDocument(lateNight, 1280);
const home = doc.routes.home;
if (home?.kind !== 'box') throw new Error('Late Night needs a Home box');

test('Late Night Home distinguishes loading, empty and failed feeds', () => {
  const context = { index: 0 };
  const visible = (env: Partial<Env>) => home.children.filter(child => (typeof child.testId === 'string' && child.testId.startsWith('latenight-home-') || child.kind === 'widget' && child.widget === 'contentLoader') &&
    holds(child.when, context, { query: '', home: { hero: [], rows: [] }, ...env } as Env)).map(child => child.kind === 'widget' ? child.widget : child.testId);
  expect(visible({ load: 'loading' })).toEqual(['contentLoader']);
  expect(visible({ load: 'loading', homeSlow: true })).toEqual([]);
  expect(visible({ load: 'failed' })).toEqual(['latenight-home-failed']);
  expect(visible({ load: 'ready' })).toEqual(['latenight-home-empty']);
  expect(visible({ load: 'ready', query: 'movie' })).toEqual(['latenight-home-empty']);
});

test('Late Night resolves text and alternative artwork for failed images', () => {
  function images(node: RNode): Extract<RNode, { kind: 'image' }>[] {
    if (node.kind === 'image') return [node];
    if (node.kind === 'box') return node.children.flatMap(images);
    if (node.kind === 'repeat') return images(node.item);
    return [];
  }
  const art = images(home);
  expect(art.some(node => node.fallback?.kind === 'text')).toBe(true);
  expect(art.some(node => node.fallback?.kind === 'image' && node.fallback.fallback?.kind === 'box')).toBe(true);
});
