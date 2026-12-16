import { expect, test } from 'bun:test';
import { artworkFitBinding, artworkPresentation, plainArtworkFrame, simpleArtworkUri } from '../src/artwork-fit';

test('only card, hero and detail artwork slots supply fit hints', () => {
  expect(artworkFitBinding('{card.poster}')).toBe('card.posterFit');
  expect(artworkFitBinding('{hero.backdrop}')).toBe('hero.backdropFit');
  expect(artworkFitBinding('{detail.thumbnail}')).toBe('detail.thumbnailFit');
  expect(artworkFitBinding('{card.logo}')).toBe('');
  expect(artworkFitBinding('/images/{card.poster}')).toBe('');
});

test('contain insets all edges equally and legacy art follows the skin', () => {
  expect(artworkPresentation('contain', 'cover')).toMatchObject({
    contentFit: 'contain', frame: { top: 12, right: 12, bottom: 12, left: 12 },
  });
  expect(artworkPresentation(undefined, 'fill')).toMatchObject({ contentFit: 'fill', inset: 0 });
  expect(artworkPresentation('cover', 'fill')).toMatchObject({ contentFit: 'cover', inset: 0 });
});

test('a decorative image can draw its layout frame only if it has no box paint', () => {
  const frame = { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', flexShrink: 1 };
  expect(plainArtworkFrame(frame)).toBe(true);
  expect(plainArtworkFrame({ ...frame, position: 'relative' })).toBe(false);
  expect(plainArtworkFrame({ ...frame, backgroundColor: '#000' })).toBe(false);
  expect(plainArtworkFrame({ ...frame, transform: [{ scale: 1.1 }] })).toBe(false);
});

test('only bare network images use the single-view loader', () => {
  const uri = 'https://server.test/cover?w=214';
  expect(simpleArtworkUri({ uri })).toBe(uri);
  expect(simpleArtworkUri({ uri: 'asset:/poster' })).toBeUndefined();
  expect(simpleArtworkUri(4)).toBeUndefined();
  expect(simpleArtworkUri(undefined)).toBeUndefined();
  const custom = { uri, cacheKey: 'poster' };
  expect(simpleArtworkUri(custom)).toBeUndefined();
});
