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
    trailerPreviewAvailable: false, playlistsAvailable: false, screens: [], surfaces: [],
    showHomeMedia: true, homeMediaExcludes: ['shows'],
  };
  const state = { navigation, home } as Env;
  const context = { index: 0 };
  expect(collection('home.media', context, state, 10).map(item => item.dest?.id)).toEqual(['movies']);
  expect(collection('nav.destinations', context, state, 10).map(item => item.dest?.id)).toEqual(['shows', 'movies']);
  expect(accessor('env.homeMediaCount')!(context, state)).toBe('1');
  expect(collection('home.media', context, { ...state, home: { ...home, showHomeMedia: false } }, 10)).toEqual([]);
});
