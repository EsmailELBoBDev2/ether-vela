import { expect, test } from 'bun:test';
import { artworkFitBinding, artworkPresentation } from '../src/artwork-fit';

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
