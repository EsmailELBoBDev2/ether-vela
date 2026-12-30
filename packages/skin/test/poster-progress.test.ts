import { expect, test } from 'bun:test';
import broadcast from '@vela/protocol/fixtures/skins/broadcast/document';
import { cinematicDoc } from '@vela/protocol/fixtures/skins/cinematic';
import gallery from '@vela/protocol/fixtures/skins/gallery/document';
import hubline from '@vela/protocol/fixtures/skins/hubline/document';
import index from '@vela/protocol/fixtures/skins/index/document';
import jellytwin from '@vela/protocol/fixtures/skins/jellytwin/document';
import kids from '@vela/protocol/fixtures/skins/kids/document';
import latenight from '@vela/protocol/fixtures/skins/latenight/document';
import lounge from '@vela/protocol/fixtures/skins/lounge/document';
import marquee from '@vela/protocol/fixtures/skins/marquee/document';
import mochi from '@vela/protocol/fixtures/skins/mochi/document';
import ribbon from '@vela/protocol/fixtures/skins/ribbon/document';
import starlit from '@vela/protocol/fixtures/skins/starlit/document';
import type { Node, SkinDocument } from '@vela/protocol/skin';
import { velaBase } from '../src/resolve/base';
import { withBase } from '../src/resolve/inherit';

const PRINTED_LABELS_FROM = 10;

/** How far each poster's progress bar reaches up from the poster's foot, in px. */
function posterBars(doc: SkinDocument): number[] {
  const reach: number[] = [];
  const visit = (value: unknown, poster: boolean): void => {
    if (Array.isArray(value)) return value.forEach(item => visit(item, poster));
    if (!value || typeof value !== 'object') return;
    const { style, children } = value as { style?: Record<string, string>; children?: Node[] };
    const ratio = style?.['aspect-ratio']?.replace(/\s/g, '');
    const inPoster = ratio ? ratio === '2/3' : poster;
    const own = JSON.stringify([style, children?.map(child => 'style' in child ? child.style : undefined)]);
    if (inPoster && style?.position === 'absolute' && own.includes('{card.progressPct}')) {
      reach.push(parseFloat(style.bottom!) + parseFloat(style.height!));
    }
    Object.values(value).forEach(item => visit(item, inPoster));
  };
  const full = withBase(doc, velaBase);
  visit([full.templates, full.routes], false);
  return reach;
}

test.each([broadcast, cinematicDoc, gallery, hubline, index, jellytwin, kids, latenight, lounge, marquee, mochi, ribbon, starlit]
  .map(doc => [doc.id, doc] as const))('%s keeps watch progress below the labels a server prints on a poster', (_, doc) => {
  const bars = posterBars(doc);
  expect(bars.length).toBeGreaterThan(0);
  expect(Math.max(...bars)).toBeLessThanOrEqual(PRINTED_LABELS_FROM);
});
