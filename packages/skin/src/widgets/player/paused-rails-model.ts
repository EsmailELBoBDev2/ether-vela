// Pure layout, thumbnail ordering and TV focus-graph model for the paused Chapters and Play Queue rails.
import type { Card } from '@vela/core';
import { pausedCastStripLayout, type PausedCastStripLayout } from './paused-cast-model';
import type { ChapterMark } from './present';
import { SCRUBBER_TEST_ID } from './remote-actions';

export type PausedRailKind = 'chapters' | 'playQueue';
export type PausedRailDirection = 'up' | 'down' | 'left' | 'right';
export type PausedRailVerticalStop = 'timeline' | 'toggle' | PausedRailKind;

export const PAUSED_CHAPTERS_TEST_ID = 'player-paused-chapters';
export const PAUSED_PLAY_QUEUE_TEST_ID = 'player-paused-play-queue';
export const PAUSED_RAIL_TOGGLE_TEST_ID = 'player-toggle';

export const PAUSED_RAIL_CARD_PREFIX: Record<PausedRailKind, string> = {
  chapters: 'player-paused-chapters-card-',
  playQueue: 'player-paused-play-queue-card-',
};

/** Compact horizontal card widths that match the paused cast strip's scale while fitting thumbnail + 2 lines. */
export const PAUSED_RAIL_CARD_WIDTH = {
  small: 204,
  regular: 236,
} as const;

export const PAUSED_RAIL_CARD_MIN_WIDTH = {
  small: 164,
  regular: 188,
} as const;

export const PAUSED_RAIL_CARD_MAX_WIDTH = {
  small: 232,
  regular: 268,
} as const;

/** Keep chapter trickplay fetches within TrickplayCache's 4-sheet retention window so sheets never thrash. */
export const MAX_CHAPTER_THUMB_SHEETS = 4;

/** The chapter playing: the last one that starts at or before the position. */
export function chapterAt(chapters: readonly ChapterMark[], position: number): number {
  let index = 0;
  chapters.forEach((c, i) => {
    if (c.seconds <= position) index = i;
  });
  return index;
}

/** Played fraction (0 to 1) within chapter `index` when it is playing. */
export function chapterProgress(chapters: readonly ChapterMark[], index: number, position: number, duration: number): number {
  const chapter = chapters[index];
  if (!chapter) return 0;
  const end = chapters[index + 1]?.seconds ?? duration;
  if (end <= chapter.seconds) return 0;
  return Math.max(0, Math.min(1, (position - chapter.seconds) / (end - chapter.seconds)));
}

/**
 * Combine the upcoming episode list with the resolved Up Next successor so the Play Queue rail
 * only appears for episodes that have a next episode and always leads with it.
 */
export function playQueueEpisodes(episodes: readonly Card[] | undefined, next: Card | null | undefined): Card[] {
  if (next === null) return [];
  const list = (episodes ?? []).filter(item => item.kind === 'episode');
  if (next && next.kind === 'episode') {
    return [next, ...list.filter(item => item.id !== next.id)];
  }
  return next ? [] : list;
}

/** Show the paused Chapters rail only when the title actually has multiple chapters to jump between. */
export function hasPausedChapters(chapters: readonly ChapterMark[]): boolean {
  return chapters.length >= 2;
}

/** Show the paused Play Queue rail only when upcoming episodes exist. */
export function hasPausedPlayQueue(episodes: readonly Card[] | undefined): boolean {
  return (episodes?.length ?? 0) > 0;
}

/** Episode artwork preference for Play Queue cards (matching Up Next). */
export function playQueueArtwork(episode: Pick<Card, 'thumbnail' | 'backdrop' | 'poster'>): string {
  return episode.thumbnail || episode.backdrop || episode.poster || '';
}

/** Episode metadata line ("S1 · E4 · 42m", or whichever parts are present). */
export function playQueueMeta(
  episode: Pick<Card, 'seasonNumber' | 'episodeNumber' | 'seasonNumberLabel' | 'episodeNumberLabel' | 'durationLabel'>,
  formatNumber: (season: string | number, episode: string | number) => string,
): string {
  const season = episode.seasonNumberLabel || (episode.seasonNumber > 0 ? episode.seasonNumber : '');
  const number = episode.episodeNumberLabel || (episode.episodeNumber > 0 ? episode.episodeNumber : '');
  const code = season !== '' && number !== '' ? formatNumber(season, number) : '';
  return [code, episode.durationLabel].filter(Boolean).join(' · ');
}

export interface PausedRailLayout {
  cardWidth: number;
  minCardWidth: number;
  maxCardWidth: number;
  stripWidth: number;
  contentWidth: number;
  scrollable: boolean;
}

/** Size a paused rail to hug its cards up to the available width, scrolling horizontally past it. */
export function pausedRailStripLayout(
  count: number,
  availableWidth: number,
  cardWidth: number,
  minCardWidth: number,
  maxCardWidth: number,
  gap: number,
  padding: number,
): PausedRailLayout {
  const strip: PausedCastStripLayout = pausedCastStripLayout(
    count,
    availableWidth,
    cardWidth,
    minCardWidth,
    maxCardWidth,
    gap,
    padding,
  );
  return {
    cardWidth: strip.creditWidth,
    minCardWidth: strip.minCreditWidth,
    maxCardWidth: strip.maxCreditWidth,
    stripWidth: strip.stripWidth,
    contentWidth: strip.contentWidth,
    scrollable: strip.scrollable,
  };
}

/** Horizontal scroll offset that keeps card `index` comfortably visible inside a rail of `stripWidth`. */
export function railScrollOffset(
  index: number,
  count: number,
  cardWidth: number,
  gap: number,
  padding: number,
  stripWidth: number,
): number {
  if (count <= 0 || cardWidth <= 0 || stripWidth <= 0) return 0;
  const clamped = Math.max(0, Math.min(count - 1, index));
  const contentWidth = count * cardWidth + Math.max(0, count - 1) * gap + padding * 2;
  const maxScroll = Math.max(0, contentWidth - stripWidth);
  if (maxScroll <= 0) return 0;
  const target = padding + clamped * (cardWidth + gap) - gap;
  return Math.max(0, Math.min(maxScroll, target));
}

/**
 * Order chapter indices outward from `current` so sequential trickplay reads fetch the playing
 * chapter and its immediate neighbours first.
 */
export function chapterThumbnailOrder(count: number, current: number): number[] {
  if (count <= 0) return [];
  const center = Math.max(0, Math.min(count - 1, current));
  const order: number[] = [center];
  for (let offset = 1; order.length < count; offset++) {
    if (center + offset < count) order.push(center + offset);
    if (center - offset >= 0) order.push(center - offset);
  }
  return order;
}

/** Visible paused rails in top-to-bottom navigation order: Chapters first, then Play Queue. */
export function pausedRailOrder(visible: { chapters: boolean; playQueue: boolean }): PausedRailKind[] {
  const rails: PausedRailKind[] = [];
  if (visible.chapters) rails.push('chapters');
  if (visible.playQueue) rails.push('playQueue');
  return rails;
}

/** Card index focused when entering a rail vertically: remembered card, else current chapter or card 0. */
export function pausedRailEntryIndex(
  kind: PausedRailKind,
  count: number,
  remembered: number | undefined,
  currentChapter: number,
): number {
  if (count <= 0) return -1;
  const fallback = kind === 'chapters' ? currentChapter : 0;
  const chosen = remembered !== undefined ? remembered : fallback;
  return Math.max(0, Math.min(count - 1, chosen));
}

/** Vertical focus destination from a paused rail row. */
export function pausedRailVerticalTarget(
  rails: readonly PausedRailKind[],
  kind: PausedRailKind,
  direction: 'up' | 'down',
): PausedRailVerticalStop | null {
  const at = rails.indexOf(kind);
  if (at < 0) return null;
  if (direction === 'up') return at === 0 ? 'timeline' : rails[at - 1]!;
  return at + 1 < rails.length ? rails[at + 1]! : 'toggle';
}

export function pausedRailCardId(kind: PausedRailKind, index: number): string {
  return `${PAUSED_RAIL_CARD_PREFIX[kind]}${index}`;
}

export function parsePausedRailCardId(testId: string | null | undefined): { kind: PausedRailKind; index: number } | null {
  if (!testId) return null;
  for (const kind of ['chapters', 'playQueue'] as const) {
    const prefix = PAUSED_RAIL_CARD_PREFIX[kind];
    if (testId.startsWith(prefix)) {
      const raw = testId.slice(prefix.length);
      if (/^\d+$/.test(raw)) return { kind, index: Number(raw) };
    }
  }
  return null;
}

export interface PausedRailKeyState {
  rails: readonly PausedRailKind[];
  counts: Record<PausedRailKind, number>;
  remembered: Partial<Record<PausedRailKind, number>>;
  currentChapter: number;
}

/**
 * Resolve a ten-foot web D-pad press from the timeline or a paused rail card.
 * Returns `consumed: true` whenever the rails own the press (including clamping at rail ends)
 * so generic spatial navigation cannot steal focus away to unrelated controls.
 */
export function pausedRailKeyMove(
  direction: PausedRailDirection,
  activeId: string | null | undefined,
  state: PausedRailKeyState,
): { consumed: boolean; target?: string } {
  if (!state.rails.length || !activeId) return { consumed: false };

  if (activeId === SCRUBBER_TEST_ID) {
    if (direction !== 'down') return { consumed: false };
    const first = state.rails[0]!;
    const idx = pausedRailEntryIndex(first, state.counts[first], state.remembered[first], state.currentChapter);
    return idx >= 0 ? { consumed: true, target: pausedRailCardId(first, idx) } : { consumed: false };
  }

  const parsed = parsePausedRailCardId(activeId);
  if (!parsed || !state.rails.includes(parsed.kind)) return { consumed: false };
  const count = state.counts[parsed.kind];
  if (count <= 0) return { consumed: false };

  if (direction === 'left') {
    return parsed.index > 0
      ? { consumed: true, target: pausedRailCardId(parsed.kind, parsed.index - 1) }
      : { consumed: true };
  }
  if (direction === 'right') {
    return parsed.index + 1 < count
      ? { consumed: true, target: pausedRailCardId(parsed.kind, parsed.index + 1) }
      : { consumed: true };
  }

  const next = pausedRailVerticalTarget(state.rails, parsed.kind, direction);
  if (!next) return { consumed: false };
  if (next === 'timeline') return { consumed: true, target: SCRUBBER_TEST_ID };
  if (next === 'toggle') return { consumed: true, target: PAUSED_RAIL_TOGGLE_TEST_ID };
  const idx = pausedRailEntryIndex(next, state.counts[next], state.remembered[next], state.currentChapter);
  return idx >= 0 ? { consumed: true, target: pausedRailCardId(next, idx) } : { consumed: true };
}
