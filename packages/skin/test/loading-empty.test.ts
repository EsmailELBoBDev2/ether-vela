import { expect, test } from 'bun:test';
import { resolveDocument, holds, fill, type RNode } from '../src/resolve';
import type { Env, Ctx } from '../src/vocabulary';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import mochi from '@vela/protocol/fixtures/skins/mochi/document';
import kids from '@vela/protocol/fixtures/skins/kids/document';

for (const doc of [cinematicDoc, mochi, kids]) {
  for (const view of ['collections', 'people', 'genres', 'recommended'] as const) {
    test(`${doc.id}: ${view} is empty only after its own successful answer`, () => {
      const root = resolveDocument({ ...doc, routes: { ...doc.routes, library: { type: 'use', template: 'velaLibraryAlternative' } } }, 1440).routes.library!;
      const ctx = { index: 0 } as Ctx;
      const texts = (status: string, tabQuery = '', collections: unknown[] = []) => {
        const env = { load: 'ready', library: { view, viewLoad: status, tabQuery, extras: { rows: [], collections, genres: [] } } } as unknown as Env;
        const result: string[] = [];
        const walk = (node: RNode) => {
          if (!holds(node.when, ctx, env)) return;
          if (node.kind === 'text') result.push(fill(node.text, ctx, env));
          if (node.kind === 'box') {
            if (node.press) result.push(`${node.press.action}:${fill(node.press.arg, ctx, env)}`);
            node.children.forEach(walk);
          }
        };
        walk(root); return result;
      };
      expect(texts('ready').length).toBe(1);
      if (view === 'collections' || view === 'people') {
        expect(texts('ready')).toEqual([`No ${view} in this library.`]);
        expect(texts('ready', 'nonexistent')).toEqual([
          `No ${view} match this search.`, 'libraryFilter:tabQuery|', 'Clear search',
        ]);
        expect(texts('ready', 'match', [{}])).toEqual([]);
        expect(texts('loading', 'nonexistent')).toEqual([]);
        expect(texts('failed', 'nonexistent')).not.toContain('Clear search');
      }
      for (const status of ['idle', 'loading']) expect(texts(status)).toEqual([]);
      expect(texts('failed').join(' ')).not.toMatch(/No collections|No people|no rows|No genres/);
    });
  }
}
