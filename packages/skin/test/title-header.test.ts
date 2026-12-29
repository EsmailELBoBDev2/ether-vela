import { expect, test } from 'bun:test';
import { detailModel } from '@vela/core';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import { fill, holds, resolveDocument, type RNode } from '../src/resolve';
import { accessor, type Env } from '../src/vocabulary';

test('short title layouts depend on height at desktop and phone widths', () => {
  const compact = accessor('env.compactTitle')!;
  for (const width of [390, 810, 1440, 1920]) {
    expect(compact({ index: 0 }, { width, height: 600 } as Env)).toBe('true');
    expect(compact({ index: 0 }, { width, height: 720 } as Env)).toBe('true');
    expect(compact({ index: 0 }, { width, height: 721 } as Env)).toBe('false');
    expect(compact({ index: 0 }, { width, height: 844 } as Env)).toBe('false');
  }
  expect(compact({ index: 0 }, { width: 810 } as Env)).toBe('false');
});

test('equivalent TV canvases use the same title layout', () => {
  const compact = accessor('env.compactTitle')!;
  for (const [width, height] of [[640, 360], [960, 540], [1920, 1080]]) {
    expect(compact({ index: 0 }, { width, height, isTV: true } as Env)).toBe('false');
  }
});

test('season actions share one row with Play or Episodes according to the viewport', () => {
  const season = { id: 'season', kind: 'season' as const, name: 'Season 1', summary: '', genres: [], artwork: [] };
  const detail = detailModel({
    title: season, canPlay: true, extras: [], chapters: [], cast: [],
    episodes: [{ ...season, id: 'episode', kind: 'episode' }],
  });

  for (const [width, height, shortLandscape] of [[1366, 844, false], [390, 844, false], [760, 360, true]] as const) {
    const env = { width, height, shortLandscape, small: width === 390, load: 'ready', detail } as Env;
    const ctx = { index: 0 };
    const rows: Extract<RNode, { kind: 'box' }>[] = [];
    const visit = (node: RNode) => {
      if (node.kind !== 'box' || !holds(node.when, ctx, env)) return;
      if (node.children.some(child => child.kind === 'widget' && child.widget === 'titleActions' && holds(child.when, ctx, env))) rows.push(node);
      node.children.forEach(visit);
    };
    visit(resolveDocument(cinematicDoc, width).routes.title!);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.children.some(child => shortLandscape
      ? child.kind === 'text' && child.role === 'heading' && child.level === 2
      : child.testId === 'detail-play')).toBe(true);
  }
});


test('the inherited title uses the fitted synopsis and title limits in a tight sheet', () => {
  const route = resolveDocument(cinematicDoc, 960).routes.title!;
  const ctx = { index: 0 };
  const summary = { route: 'title', isTV: true, titleFrameRoom: 500, load: 'ready' } as Env;
  const spacious = { ...summary, titleFrameRoom: 737 };
  const visit = (node: RNode): RNode[] => node.kind === 'box' ? [node, ...node.children.flatMap(visit)] : [node];
  const nodes = visit(route);
  const heading = nodes.find(n => n.testId === 'detail-heading')!;
  const synopsis = nodes.find(n => n.kind === 'text' && n.summary && n.states.length > 0)!;
  const rows = (node: RNode, env: Env) => node.states.find(state => holds(state.when, ctx, env))?.layer.style ?? node.base.style;
  expect(fill(rows(heading, summary)['line-clamp'], ctx, summary)).toBe('1');
  expect(fill(rows(synopsis, summary)['line-clamp'], ctx, summary)).toBe('2');
  expect(fill(rows(synopsis, spacious)['line-clamp'], ctx, spacious)).toBe('3');
});
