import type { DetailModel, EpisodeSpoilerSettings } from '@vela/core';
import { episodeSpoilersFor } from '../../episode-spoilers';

/** Use the show's billing when there are no episode credits or guest credits could spoil an unwatched episode. */
export function pausedCastSource(detail: DetailModel | undefined, settings: EpisodeSpoilerSettings): 'title' | 'show' {
  const card = detail?.title[0];
  if (!card || card.kind !== 'episode') return 'title';
  const spoilers = episodeSpoilersFor(card, settings);
  return !detail?.castPeople.length || (spoilers && Object.values(spoilers).some(Boolean)) ? 'show' : 'title';
}

/** Place the compact strip above the measured transport (and its optional skip button). */
export function pausedCastBounds(
  controlsTop: number, chromeTop: number, headerHeight: number, stripHeight: number, gap: number, skipHeight: number,
): { top: number; bottom: number } | undefined {
  const bottom = controlsTop - gap - skipHeight;
  const top = bottom - stripHeight;
  if (Number.isFinite(top) && top >= chromeTop + headerHeight) return { top, bottom };
}
