import { expect, test } from 'bun:test';
import type { Card } from '@vela/core';
import {
  chapterAt,
  chapterProgress,
  chapterThumbnailOrder,
  hasPausedChapters,
  hasPausedPlayQueue,
  parsePausedRailCardId,
  pausedRailCardId,
  pausedRailEntryIndex,
  pausedRailKeyMove,
  pausedRailOrder,
  pausedRailStripLayout,
  pausedRailVerticalTarget,
  playQueueArtwork,
  playQueueEpisodes,
  playQueueMeta,
  railScrollOffset,
} from '../src/widgets/player/paused-rails-model';
import type { ChapterMark } from '../src/widgets/player/present';

function ep(id: string, seasonNumber: number, episodeNumber: number, extra: Partial<Card> = {}): Card {
  return {
    id,
    kind: 'episode',
    name: `Episode ${episodeNumber}`,
    seasonNumber,
    episodeNumber,
    seasonNumberLabel: String(seasonNumber),
    episodeNumberLabel: String(episodeNumber),
    durationLabel: '42m',
    thumbnail: `https://example.test/${id}-thumb.jpg`,
    backdrop: '',
    poster: '',
    ...extra,
  } as Card;
}

const chapters: ChapterMark[] = [
  { id: 'c0', name: 'Cold Open', seconds: 0, at: 0 },
  { id: 'c1', name: 'Titles', seconds: 120, at: 0.1 },
  { id: 'c2', name: 'Act One', seconds: 300, at: 0.25 },
  { id: 'c3', name: 'Act Two', seconds: 720, at: 0.6 },
  { id: 'c4', name: 'Credits', seconds: 1080, at: 0.9 },
];

test('paused Chapters rail requires at least two chapters', () => {
  expect(hasPausedChapters([])).toBe(false);
  expect(hasPausedChapters([chapters[0]!])).toBe(false);
  expect(hasPausedChapters(chapters.slice(0, 2))).toBe(true);
});

test('chapterProgress computes playing fraction within middle and final chapters', () => {
  expect(chapterAt(chapters, 210)).toBe(1);
  expect(chapterProgress(chapters, 1, 210, 1200)).toBeCloseTo(0.5);
  expect(chapterProgress(chapters, 4, 1140, 1200)).toBeCloseTo(0.5);
  expect(chapterProgress(chapters, 0, -5, 1200)).toBe(0);
  expect(chapterProgress(chapters, 0, 500, 1200)).toBe(1);
  expect(chapterProgress(chapters, 99, 100, 1200)).toBe(0);
});

test('playQueueEpisodes hides when there is no next episode and leads with next otherwise', () => {
  const e2 = ep('e2', 1, 2);
  const e3 = ep('e3', 1, 3);
  const e4 = ep('e4', 1, 4);
  const film = { ...e2, id: 'm2', kind: 'movie' } as Card;

  expect(playQueueEpisodes([e2, e3], null)).toEqual([]);
  expect(playQueueEpisodes([e2, e3], film)).toEqual([]);
  expect(playQueueEpisodes([], e2)).toEqual([e2]);
  expect(playQueueEpisodes([e3, e2, e4], e2)).toEqual([e2, e3, e4]);
  expect(playQueueEpisodes([e2, e3], undefined)).toEqual([e2, e3]);
  expect(hasPausedPlayQueue([])).toBe(false);
  expect(hasPausedPlayQueue([e2])).toBe(true);
});

test('playQueueArtwork and playQueueMeta format episode stills, S/E code and runtime', () => {
  const fmt = (s: string | number, e: string | number) => `S${s} · E${e}`;
  expect(playQueueArtwork(ep('e2', 1, 2))).toBe('https://example.test/e2-thumb.jpg');
  expect(playQueueArtwork(ep('e2', 1, 2, { thumbnail: '', backdrop: 'https://example.test/bg.jpg' }))).toBe('https://example.test/bg.jpg');
  expect(playQueueArtwork(ep('e2', 1, 2, { thumbnail: '', backdrop: '', poster: 'https://example.test/p.jpg' }))).toBe('https://example.test/p.jpg');
  expect(playQueueArtwork(ep('e2', 1, 2, { thumbnail: '', backdrop: '', poster: '' }))).toBe('');

  expect(playQueueMeta(ep('e2', 1, 4, { durationLabel: '44m' }), fmt)).toBe('S1 · E4 · 44m');
  expect(playQueueMeta(ep('e2', 1, 4, { durationLabel: '' }), fmt)).toBe('S1 · E4');
  expect(playQueueMeta(ep('e2', 0, 0, { seasonNumberLabel: '', episodeNumberLabel: '', durationLabel: '44m' }), fmt)).toBe('44m');
});

test('pausedRailStripLayout hugs short lists and scrolls past available width', () => {
  const two = pausedRailStripLayout(2, 1200, 236, 188, 268, 6, 4);
  expect(two.cardWidth).toBe(236);
  expect(two.stripWidth).toBe(2 * 236 + 6 + 8);
  expect(two.scrollable).toBe(false);

  const ten = pausedRailStripLayout(10, 900, 236, 188, 268, 6, 4);
  expect(ten.stripWidth).toBe(900);
  expect(ten.scrollable).toBe(true);
  expect(railScrollOffset(0, 10, 236, 6, 4, 900)).toBe(0);
  expect(railScrollOffset(3, 10, 236, 6, 4, 900)).toBe(4 + 3 * (236 + 6) - 6);
  expect(railScrollOffset(9, 10, 236, 6, 4, 900)).toBe(ten.contentWidth - 900);
});

test('chapterThumbnailOrder radiates outward from the current chapter', () => {
  expect(chapterThumbnailOrder(0, 0)).toEqual([]);
  expect(chapterThumbnailOrder(5, 0)).toEqual([0, 1, 2, 3, 4]);
  expect(chapterThumbnailOrder(5, 2)).toEqual([2, 3, 1, 4, 0]);
  expect(chapterThumbnailOrder(5, 4)).toEqual([4, 3, 2, 1, 0]);
});

test('TV focus graph enters from timeline, moves between cards and rails, and exits to toggle', () => {
  const both = pausedRailOrder({ chapters: true, playQueue: true });
  expect(both).toEqual(['chapters', 'playQueue']);
  expect(pausedRailVerticalTarget(both, 'chapters', 'up')).toBe('timeline');
  expect(pausedRailVerticalTarget(both, 'chapters', 'down')).toBe('playQueue');
  expect(pausedRailVerticalTarget(both, 'playQueue', 'up')).toBe('chapters');
  expect(pausedRailVerticalTarget(both, 'playQueue', 'down')).toBe('toggle');

  const onlyQueue = pausedRailOrder({ chapters: false, playQueue: true });
  expect(pausedRailVerticalTarget(onlyQueue, 'playQueue', 'up')).toBe('timeline');
  expect(pausedRailVerticalTarget(onlyQueue, 'playQueue', 'down')).toBe('toggle');

  expect(pausedRailEntryIndex('chapters', 5, undefined, 2)).toBe(2);
  expect(pausedRailEntryIndex('chapters', 5, 4, 2)).toBe(4);
  expect(pausedRailEntryIndex('playQueue', 4, undefined, 2)).toBe(0);
  expect(pausedRailEntryIndex('playQueue', 4, 9, 2)).toBe(3);

  const state = {
    rails: both,
    counts: { chapters: 5, playQueue: 3 },
    remembered: { playQueue: 1 },
    currentChapter: 2,
  };

  // Down from timeline enters chapters at the playing chapter.
  expect(pausedRailKeyMove('down', 'player-scrub', state)).toEqual({
    consumed: true,
    target: pausedRailCardId('chapters', 2),
  });
  // Left/Right on timeline still belong to timeline seeking.
  expect(pausedRailKeyMove('left', 'player-scrub', state)).toEqual({ consumed: false });
  expect(pausedRailKeyMove('right', 'player-scrub', state)).toEqual({ consumed: false });
  // Unrelated controls are untouched.
  expect(pausedRailKeyMove('down', 'player-toggle', state)).toEqual({ consumed: false });

  // Horizontal movement inside rail clamps at ends while consuming the press.
  expect(pausedRailKeyMove('left', pausedRailCardId('chapters', 0), state)).toEqual({ consumed: true });
  expect(pausedRailKeyMove('right', pausedRailCardId('chapters', 0), state)).toEqual({
    consumed: true,
    target: pausedRailCardId('chapters', 1),
  });
  expect(pausedRailKeyMove('right', pausedRailCardId('chapters', 4), state)).toEqual({ consumed: true });

  // Vertical transitions: Chapters -> Timeline (up) and Play Queue (down, remembered card 1).
  expect(pausedRailKeyMove('up', pausedRailCardId('chapters', 2), state)).toEqual({
    consumed: true,
    target: 'player-scrub',
  });
  expect(pausedRailKeyMove('down', pausedRailCardId('chapters', 2), state)).toEqual({
    consumed: true,
    target: pausedRailCardId('playQueue', 1),
  });

  // Play Queue -> Chapters (up) and Toggle (down).
  expect(pausedRailKeyMove('up', pausedRailCardId('playQueue', 1), state)).toEqual({
    consumed: true,
    target: pausedRailCardId('chapters', 2),
  });
  expect(pausedRailKeyMove('down', pausedRailCardId('playQueue', 1), state)).toEqual({
    consumed: true,
    target: 'player-toggle',
  });

  // Card testID parsing rejects non-numeric suffixes.
  expect(parsePausedRailCardId('player-paused-chapters-card-12')).toEqual({ kind: 'chapters', index: 12 });
  expect(parsePausedRailCardId('player-paused-play-queue-card-0')).toEqual({ kind: 'playQueue', index: 0 });
  expect(parsePausedRailCardId('player-paused-chapters-card-x')).toBeNull();
});
