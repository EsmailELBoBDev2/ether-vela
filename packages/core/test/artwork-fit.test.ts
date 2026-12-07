import { expect, test } from 'bun:test';
import { card, detailModel, entry } from '../src/discovery/models';
import { freshCard } from '../src/discovery/progress';
import { libraryCardArtwork } from '../src/library-presentation';
import type { ArtworkRef, Title } from '../src/wire';

function art(kind: ArtworkRef['kind'], fit?: ArtworkRef['fit']): ArtworkRef {
  return { id: kind, kind, tag: 'fixture', fit, sizes: [{ width: 640, height: 160, url: `/${kind}` }] };
}

const episode: Title = { id: 'episode', name: 'Episode', kind: 'episode', summary: '', genres: [], artwork: [] };

test('On Now channel entries preserve each artwork slot and accept older artwork', () => {
  const model = entry({ id: 'entry', kind: 'channel', receiptToken: '', channel: {
    id: 'station', number: '1', name: 'Station', kind: 'tv', favorite: false,
    artwork: [art('poster'), art('backdrop', 'contain'), art('thumb', 'cover')],
  } });
  expect(model).toMatchObject({
    poster: '/poster', backdrop: '/backdrop', backdropFit: 'contain', thumbnail: '/thumb', thumbnailFit: 'cover',
  });
  expect(model.posterFit).toBeUndefined();
});

test('a landscape fallback carries the fit of the artwork actually selected', () => {
  const thumb = art('thumb', 'contain');
  const missing = { ...art('still', 'cover'), sizes: [] };
  const model = card({ ...episode, artwork: [missing, thumb] });
  expect(model).toMatchObject({ backdrop: '/thumb', backdropFit: 'contain' });
  expect(libraryCardArtwork(model, 'landscape')).toMatchObject({ poster: '/thumb', posterFit: 'contain' });
  expect(card({ ...episode, presentation: { cardShape: 'landscape' }, artwork: [thumb] }))
    .toMatchObject({ poster: '/thumb', posterFit: 'contain' });
});

test('episode shelves keep the still fit and title pages use the backdrop fit', () => {
  const title = { ...episode, artwork: [art('backdrop', 'contain'), art('still', 'cover')] };
  expect(card(title)).toMatchObject({ backdrop: '/still', backdropFit: 'cover' });
  expect(detailModel({ title, extras: [], chapters: [], cast: [] }).title[0])
    .toMatchObject({ backdrop: '/backdrop', backdropFit: 'contain' });
});

test('a card refresh keeps the fit of the image already on screen', () => {
  const shown = card({ ...episode, artwork: [art('poster', 'contain')] });
  const fresh = card({ ...episode, artwork: [art('poster', 'cover'), art('still', 'contain')] });
  expect(freshCard(shown, fresh)).toMatchObject({
    poster: '/poster', posterFit: 'contain', backdrop: '/still', backdropFit: 'contain',
  });
});
