import { expect, test } from 'bun:test';
import { holds, resolveDocument, type RNode } from '../src/resolve';
import { onTrailerCard, trailerCard } from '../src/resolve/trailer-card';
import { clearFilledLabel } from '../src/shell-header';
import type { Ctx, Env } from '../src/vocabulary';

const nodes = (node: RNode): RNode[] => node.kind === 'repeat' ? [node, ...nodes(node.item)]
  : node.kind === 'box' ? [node, ...node.children.flatMap(nodes)] : [node];
const SKINS = ['cinematic', 'mochi', 'marquee', 'jellytwin', 'lounge', 'latenight', 'kids', 'broadcast', 'ribbon', 'hubline', 'gallery', 'prism', 'starlit'];

for (const id of SKINS) {
  test(`${id}: every picture card in a Home row can widen for its trailer`, async () => {
    const module = await import(id === 'cinematic' ? '@vela/protocol/fixtures/skins/cinematic' : `@vela/protocol/fixtures/skins/${id}/document`);
    for (const width of [600, 1920]) {
      const items = nodes(resolveDocument(module.cinematicDoc ?? module.default, width).routes.home!)
        .flatMap(node => node.kind === 'repeat' && node.over === 'row.items' ? [node.item] : []);
      const pictured = items.filter(item => nodes(item).some(node => node.kind === 'box' && node.cardFrame
          // Not a collection's door, which sets a logo of its own over dimmed artwork.
          && !nodes(node).some(child => child.kind === 'image' && !child.artworkFitBinding)));
      expect(pictured.length).toBeGreaterThan(0);
      for (const item of pictured) {
        const card = nodes(item).flatMap(node => node.kind === 'box' ? trailerCard(node) ?? [] : [])[0]!;
        expect(card.artHeightPerWidth).toBeGreaterThan(0.4);
        expect(card.artwork.cardFrame).toBe(true);
        // The control that opens the title carries the hover and focus the trailer follows.
        expect(nodes(item).some(node => node.kind === 'box' && node.press?.action === 'select' && node.group)).toBe(true);
        expect(card.path.every(onTrailerCard)).toBe(true);
        // One trailer per card, over the picture and under the card's progress and badges.
        const frame = card.path.at(-1)!;
        const at = frame.children.findIndex(child => child.kind === 'widget' && child.widget === 'cardPreview');
        expect(nodes(item).filter(node => node.kind === 'widget' && node.widget === 'cardPreview').length).toBe(1);
        expect(frame.children.slice(at + 1).some(child => nodes(child).some(node => node.kind === 'image'))).toBe(false);
        const last = frame.children.at(-1)!;
        expect(last.kind === 'widget' && last.widget).toBe('cardPreviewTitle');
      }
    }
  });
}

test('a label on its own fill drops the shadow the header gives light text over a picture', () => {
  const alpha = (color: string) => color === '#ffffff' ? 1 : color === '#ffffff28' ? 0.16 : 0;
  const shadow = (style: Record<string, string>) => { clearFilledLabel(style, alpha); return style['text-shadow']; };
  expect(shadow({ 'background-color': '#ffffff' })).toBe('none');
  expect(shadow({ 'background-image': 'linear-gradient(90deg, #fff 0%, #eee 100%)' })).toBe('none');
  // A faint hover wash still sits on the picture, and an authored shadow is the skin's choice.
  expect(shadow({ 'background-color': '#ffffff28' })).toBeUndefined();
  expect(shadow({ 'background-color': 'transparent' })).toBeUndefined();
  expect(shadow({ 'background-color': '#ffffff', 'text-shadow': '0px 1px 2px #000' })).toBe('0px 1px 2px #000');
});

test("a skin's own name on the artwork rests while the trailer names the film", async () => {
  const { default: hubline } = await import('@vela/protocol/fixtures/skins/hubline/document');
  const home = nodes(resolveDocument(hubline, 1920).routes.home!);
  const card = home.flatMap(node => node.kind === 'box' ? trailerCard(node) ?? [] : [])[0]!;
  const label = card.path.at(-1)!.children.find(child => child.kind === 'box' && child.children.some(entry => entry.kind === 'text'))!;
  const drawn = (cardId: string) => holds(label.when, { card: { id: 'a' }, row: { id: 'r' }, index: 0 } as Ctx, { preview: { cardId, rowId: 'r', heroId: '' } } as Env);
  expect(drawn('')).toBe(true);
  expect(drawn('a')).toBe(false);
});
