import { msg, number, type Card, type EpisodeSpoilerSettings } from '@vela/core';

type EpisodeWatch = Pick<Card, 'kind' | 'played' | 'progressSeconds'>;

export function episodeSpoilersFor(card: EpisodeWatch, settings?: EpisodeSpoilerSettings): EpisodeSpoilerSettings | undefined {
  if (card.kind === 'episode' && !card.played && card.progressSeconds <= 0) return settings;
}

export function numberedEpisode(episode: number): string {
  return episode > 0 ? msg('marquee.episodeNumber', { episode: number(episode) }) : msg('ui.episode');
}

/** The display copy used by cards, detail pages and player previews. Empty artwork uses the surface's placeholder. */
export function episodeSpoilerCard(card: Card, settings?: EpisodeSpoilerSettings): Card {
  const spoilers = episodeSpoilersFor(card, settings);
  if (!spoilers) return card;
  const { hideEpisodeNames, hideEpisodeSummaries, hideEpisodeStills } = spoilers;
  if (!hideEpisodeNames && !hideEpisodeSummaries && !hideEpisodeStills) return card;
  return {
    ...card,
    ...(hideEpisodeNames ? { name: numberedEpisode(card.episodeNumber) } : {}),
    ...(hideEpisodeSummaries ? { summary: '' } : {}),
    ...(hideEpisodeStills ? { poster: '', backdrop: '', thumbnail: '', logo: '', accent: '' } : {}),
  };
}
