import { expect, test } from 'bun:test';
import { homeWarmArtwork } from '../src/home-heat';

const poster = (id: string) => ({ poster: id, backdrop: `${id}-wide` });

test('warms artworks beyond the initial three cards and limits the lookahead', () => {
  const cards = 'ABCDEFG'.split('').map(poster);
  const warmed = homeWarmArtwork([{ items: cards }, { items: cards }, { items: cards }, { items: [poster('extra')] }]);
  expect(warmed.map(item => item.image)).toEqual(['D', 'E', 'F', 'A', 'B', 'C']);
});

test('uses the row or card art shape and falls back when its artwork is missing', () => {
  expect(homeWarmArtwork([
    { items: [] },
    { card: 'landscape', items: [poster('A'), { poster: 'B', backdrop: '' }, { ...poster('C'), shape: 'square' }] },
  ])).toEqual([
    { image: 'A-wide', shape: 'landscape' },
    { image: 'B', shape: 'landscape' },
    { image: 'C', shape: 'square' },
  ]);
});
