import { entry } from '@vela/core';
import { expect, test } from 'bun:test';
import { accessor, collection, type Env } from '../src/vocabulary';

test('expanded rows and real collections have distinct page labels', () => {
  const read = accessor('collection.kindLabel')!;
  const context = { index: 0 };
  expect(read(context, { collection: { kind: 'row', moreLoading: false } } as Env)).toBe('See all');
  expect(read(context, { collection: { kind: 'collection', moreLoading: false } } as Env)).toBe('Collection');
});

test('My Media omits excluded libraries while navigation still lists them', () => {
  const navigation = [
    { id: 'shows', name: 'Shows', kind: 'shows', backdrop: '' },
    { id: 'movies', name: 'Movies', kind: 'movies', backdrop: '' },
  ];
  const home: NonNullable<Env['home']> = {
    viewer: '', viewerAvatar: '', defaultSkinId: 'jellytwin', skins: [], hero: [], heroActions: [],
    heroPreviewIds: [], previews: [], rows: [], nextCursor: '', liveAvailable: false,
    libraryLiveAvailable: false, aiAvailable: false, descriptiveAvailable: false,
    trailerPreviewAvailable: false, screens: [], surfaces: [],
    showHomeMedia: true, homeMediaExcludes: ['shows'],
  };
  const state = { navigation, home } as Env;
  const context = { index: 0 };
  expect(collection('home.media', context, state, 10).map(item => item.dest?.id)).toEqual(['movies']);
  expect(collection('nav.destinations', context, state, 10).map(item => item.dest?.id)).toEqual(['shows', 'movies']);
  expect(accessor('env.homeMediaCount')!(context, state)).toBe('1');
  expect(collection('home.media', context, { ...state, home: { ...home, showHomeMedia: false } }, 10)).toEqual([]);
});

test('navigation distinguishes media and experiences even for destinations of the same kind', () => {
  const navigation = [
    { id: '1', name: 'Recordings', kind: 'mixed', backdrop: '', media: 'music', experience: 'listen' },
    { id: '2', name: 'Albums', kind: 'mixed', backdrop: '', media: 'photo', experience: 'gallery' },
    { id: '3', name: 'Archive', kind: 'mixed', backdrop: '' },
  ] satisfies Env['navigation'];
  const env = { navigation } as Env;
  const contexts = collection('nav.destinations', { index: 0 }, env, 10);
  expect(contexts.map(c => accessor('dest.media')!(c, env))).toEqual(['music', 'photo', '']);
  expect(contexts.map(c => accessor('dest.experience')!(c, env))).toEqual(['listen', 'gallery', '']);
});

test('same-name collection cards can be distinguished by their announced title counts', () => {
  const read = accessor('card.label')!;
  const env = {} as Env;
  const card = (id: string, itemCount?: number) => entry({
    id, targetId: id, kind: 'collection', name: 'Ocean & Underwater', artwork: [], receiptToken: '', itemCount,
  });
  expect(read({ index: 0, card: card('curated', 100) }, env)).toBe('Open Ocean & Underwater, 100 titles');
  expect(read({ index: 1, card: card('complete', 2291) }, env)).toBe('Open Ocean & Underwater, 2,291 titles');
  expect(read({ index: 2, card: card('unreported') }, env)).toBe('Open Ocean & Underwater');
});
