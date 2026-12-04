import { expect, test } from 'bun:test';
import type { Platform, SkinDocument } from '@vela/protocol/skin';
import { RENDERER_VERSION, prepareDocument } from '../src/resolve';

const platforms: Platform[] = ['ios', 'android', 'web', 'desktop', 'tv'];
const doc: SkinDocument = {
  schema: 1, renderer: RENDERER_VERSION, id: 'variant-probe', name: 'Variants', version: '1', swatches: [],
  slots: {
    home: {
      type: 'box',
      style: { width: '10px', height: '10px' },
      small: { width: '11px' },
      wide: { width: '12px' },
      below: { 500: { height: '20px' } },
      above: { 1500: { height: '30px' } },
      tv: { width: '13px', 'padding-top': '1px' },
      fold: { width: '14px', 'padding-bottom': '2px' },
      platforms: Object.fromEntries(platforms.map((platform, i) => [platform, { width: `${15 + i}px` }])),
    },
  },
};

test('skin variants layer viewport, TV, fold and platform styles in order', () => {
  const style = (width: number, facts = {}) =>
    prepareDocument(doc, 'en', undefined, { ...facts, lazy: true })(width).routes.home!.base.style;
  expect(style(900)).toMatchObject({ width: '10px', height: '10px' });
  expect(style(390)).toMatchObject({ width: '11px', height: '20px' });
  expect(style(1600)).toMatchObject({ width: '12px', height: '30px' });
  expect(style(1600, { tv: true })).toMatchObject({ width: '13px', 'padding-top': '1px' });
  expect(style(1600, { tv: true, fold: true })).toMatchObject({ width: '14px', 'padding-top': '1px', 'padding-bottom': '2px' });
  for (const [i, platform] of platforms.entries()) {
    expect(style(1600, { platform, tv: true, fold: true })).toMatchObject({ width: `${15 + i}px`, 'padding-top': '1px', 'padding-bottom': '2px' });
  }
});
