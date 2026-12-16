import { expect, test } from 'bun:test';
import broadcast from '@vela/protocol/fixtures/skins/broadcast/document';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import index from '@vela/protocol/fixtures/skins/index/document';
import hubline from '@vela/protocol/fixtures/skins/hubline/document';
import gallery from '@vela/protocol/fixtures/skins/gallery/document';
import jellytwin from '@vela/protocol/fixtures/skins/jellytwin/document';
import kids from '@vela/protocol/fixtures/skins/kids/document';
import latenight from '@vela/protocol/fixtures/skins/latenight/document';
import lounge from '@vela/protocol/fixtures/skins/lounge/document';
import marquee from '@vela/protocol/fixtures/skins/marquee/document';
import mochi from '@vela/protocol/fixtures/skins/mochi/document';
import ribbon from '@vela/protocol/fixtures/skins/ribbon/document';
import { resolveDocument, type RNode } from '../src/resolve';

function nodes(node: RNode | undefined): RNode[] {
  if (!node) return [];
  if (node.kind === 'box') return [node, ...node.children.flatMap(nodes)];
  if (node.kind === 'repeat') return [node, ...nodes(node.item)];
  return [node];
}

test.each([broadcast, cinematicDoc, index, jellytwin, kids, latenight, lounge, marquee, mochi, ribbon, hubline, gallery])(
  '$name has a header Search action and no field on Home',
  skin => {
    for (const width of [390, 800, 1920]) {
      const doc = resolveDocument(skin, width);
      const shell = nodes(doc.shell);
      const home = nodes(doc.routes.home);
      expect(shell.some(node => node.kind === 'box' && node.press?.action === 'search')).toBe(true);
      expect([...shell, ...home].some(node =>
        node.kind === 'slot' && node.slot === 'searchField'
        || node.kind === 'widget' && node.widget === 'searchInput'
      )).toBe(false);
      expect(doc.routes.search).toBeDefined();
    }
  },
);
