import type { EpisodeSpoilerSettings, Row } from '@vela/core';
import { episodeSpoilerCard } from '@vela/skin/src/episode-spoilers';

/** Use the same display cards as Home. The shelf skips entries without safe artwork. */
export function topShelfRows(rows: Row[] | undefined, spoilers: EpisodeSpoilerSettings): Row[] | undefined {
  if (!spoilers.hideEpisodeNames && !spoilers.hideEpisodeStills) return rows;
  return rows?.map(row => row.purpose === 'continue'
    ? { ...row, items: row.items.map(card => {
        const masked = episodeSpoilerCard(card, spoilers);
        if (masked.name !== card.name && masked.episodeContext) return { ...masked, name: '' };
        return masked;
      }) }
    : row);
}
