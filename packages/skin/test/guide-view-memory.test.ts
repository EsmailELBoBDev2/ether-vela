import { expect, test } from 'bun:test';
import { LiveController } from '../src/widgets/guide/controller';
import type { GuideViewChoice } from '@vela/core';

const source = {
  channels: async () => ({ items: [], continuation: 'exhausted' as const }),
  guide: async (q: { from: string; until: string }) => ({ from: q.from, until: q.until, items: [], continuation: 'exhausted' as const }),
  tune: async () => { throw new Error('Unexpected tune'); },
  stop: async () => {},
};

test('the controller opens on the remembered guide view and saves each change when made', () => {
  const saved: GuideViewChoice[] = [];
  const controller = new LiveController({
    scope: 'guide-view', memory: { get: () => null, set: () => {} }, openWatch: () => {}, source,
    guideView: { zoom: 0, filter: 'favourites' },
    onGuideView: change => saved.push(change),
  });
  try {
    expect(controller.view().guideView).toEqual({ zoom: 0, filter: 'favourites', tab: '' });
    controller.setGuideView({ tab: 'sports' });
    expect(controller.view().guideView).toEqual({ zoom: 0, filter: 'favourites', tab: 'sports' });
    controller.setGuideView({ zoom: 1, filter: 'all', tab: '' });
    expect(controller.view().guideView).toEqual({ zoom: 1, filter: 'all', tab: '' });
    expect(saved).toEqual([{ tab: 'sports' }, { zoom: 1, filter: 'all', tab: '' }]);
  } finally { controller.dispose(); }
});

test('a controller without a remembered view opens on the defaults', () => {
  const controller = new LiveController({
    scope: 'guide-view-defaults', memory: { get: () => null, set: () => {} }, openWatch: () => {}, source,
  });
  try {
    expect(controller.view().guideView).toEqual({ zoom: 1, filter: 'all', tab: '' });
  } finally { controller.dispose(); }
});
