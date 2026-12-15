// Apple TV's focus engine moves only to what lies in line with the focused control. On TV each
// direct child of a route with something focusable is drawn as one focus band (render-box's
// tvGuide), and Down from one band enters the next one wherever its controls sit. The server
// scope row is centred, while search draws its cards from the left edge. With the scope and the
// results in one band, Down from the scope found nothing when the first row of cards ended left of
// the centre, so focus stayed on Back and the two scope chips.
import { expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import type { SkinDocument } from '@vela/protocol/skin';
import { holds, resolveDocument, type RNode } from '../src/resolve';
import { searchView } from '../src/widgets/search/view';
import { initialSearch } from '../../core/src/store/search';
import type { Card } from '../../core/src/models';
import type { Ctx, Env } from '../src/vocabulary';

const fixtures = join(import.meta.dir, '../../protocol/fixtures/skins');
const documents: [string, SkinDocument][] = [['cinematic', cinematicDoc]];
for (const folder of readdirSync(fixtures, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && existsSync(join(fixtures, entry.name, 'document.ts')))
  .map(entry => entry.name).sort()) {
  documents.push([folder, (await import(join(fixtures, folder, 'document.ts'))).default as SkinDocument]);
}

const c = { index: 0 } as Ctx;
const env = (query: string, all: boolean): Env => ({
  query,
  search: searchView({
    ...initialSearch,
    query,
    fast: { ...initialSearch.fast, status: 'ready', items: [{ id: 'match', name: 'Match' } as Card] },
    ...(all ? { sections: [] } : {}),
  }, true),
}) as Env;

const presses = (node: RNode): string[] => {
  if (node.kind === 'repeat') return presses(node.item);
  if (node.kind !== 'box') return [];
  return [...(node.press ? [node.press.action] : []), ...node.children.flatMap(presses)];
};

const tvSearch = (skin: SkinDocument) => {
  const route = resolveDocument(skin, 1920, 'en', undefined, { tv: true, platform: 'tv', lazy: true }).routes.search;
  if (route?.kind !== 'box') throw new Error('Search needs a results scroller');
  return route;
};

test.each(documents)('%s: the TV search scope is a focus band of its own, apart from the results', (_, skin) => {
  const bands = tvSearch(skin).children;
  const scope = bands.filter(band => presses(band).includes('searchScope'));
  expect(scope).toHaveLength(1);
  expect(new Set(presses(scope[0]!))).toEqual(new Set(['searchScope']));
  // Both scopes still have their results in a band below the scope.
  for (const all of [false, true]) {
    const shown = bands.filter(band => holds(band.when, c, env('James Bond', all)));
    const at = shown.indexOf(scope[0]!);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(shown.slice(at + 1).some(band => presses(band).some(action => action !== 'searchScope'))).toBe(true);
  }
});

test.each(documents)('%s: the TV search route shows nothing until the text is non-blank', (_, skin) => {
  const route = tvSearch(skin);
  for (const all of [false, true]) {
    for (const query of ['', ' \t ']) {
      expect(route.children.some(band => holds(band.when, c, env(query, all)))).toBe(false);
    }
  }
});
