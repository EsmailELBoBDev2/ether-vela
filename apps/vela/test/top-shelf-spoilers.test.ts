import { expect, test } from 'bun:test';
import { card, type Row } from '@vela/core';
import { topShelfPublication } from '../../../modules/vela-top-shelf/src/model';
import { topShelfRows } from '../src/top-shelf-rows';

const episode = card({
  id: 'e3', kind: 'episode', episodeNumber: 3, name: 'Pressure Drop', summary: '', genres: [], artwork: [],
}, '', undefined, 800);
const still = 'https://art.example/e3/still.jpg';
const watchedArt = 'https://art.example/e2/still.jpg';
const rows = [{
  id: 'continue', purpose: 'continue', name: 'Continue Watching',
  items: [
    { ...episode, thumbnail: still },
    { ...episode, id: 'e2', name: 'The Night Watch', progressSeconds: 15, thumbnail: watchedArt },
  ],
}] as Row[];

test('the Apple TV shelf uses the masked episode title even without a show name', () => {
  const visible = topShelfRows(rows, { hideEpisodeNames: true, hideEpisodeStills: false, hideEpisodeSummaries: false });
  const shelf = topShelfPublication(visible, 'viewer')!;
  expect(shelf.snapshot.items[0]?.title).toBe('Episode 3');
  expect(shelf.downloads[0]?.url).toBe(still);
});

test('the Apple TV shelf never requests an unwatched episode still while hiding stills', () => {
  const visible = topShelfRows(rows, { hideEpisodeNames: false, hideEpisodeStills: true, hideEpisodeSummaries: false });
  const shelf = topShelfPublication(visible, 'viewer')!;
  expect(shelf.snapshot.items.map(item => item.id)).toEqual(['e2']);
  expect(shelf.downloads.map(download => download.url)).toEqual([watchedArt]);
  expect(rows[0]!.items[0]!.thumbnail).toBe(still);
});
