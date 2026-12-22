import { msg, type Card } from '@vela/core';

export function pausedInfoLayout(
  rowWidth: number,
  tabsWidth: number,
  episodeWidth: number,
  episodeSpacing: number,
  outerGutters: number,
) {
  const fullWidth = Math.ceil(tabsWidth + episodeWidth + episodeSpacing);
  const showEpisode = episodeWidth > 0 && fullWidth <= rowWidth;
  // Only the tabs can borrow from the outer gutters.
  const tabsFit = Math.min(Math.ceil(tabsWidth), rowWidth + outerGutters);
  return {
    width: showEpisode ? fullWidth : tabsFit,
    extraWidth: Math.max(0, tabsFit - rowWidth),
    showEpisode,
  };
}

type EpisodeFacts = Pick<Card, 'kind' | 'name' | 'seasonNumberLabel' | 'episodeNumberLabel'>;

type TitleFacts = EpisodeFacts & Pick<Card, 'id' | 'showId' | 'showName' | 'logo'>;

export interface PlayingTitleFacts {
  title?: TitleFacts;
  card?: TitleFacts;
  showId?: string;
  show?: Pick<Card, 'id' | 'kind' | 'name' | 'logo'>;
}

export function pausedTitle(id: string, fallback: string, facts: PlayingTitleFacts = {}) {
  const card = facts.card?.id === id ? facts.card : undefined;
  const title = facts.title?.id === id ? facts.title : card;
  const logo = title?.logo || card?.logo || '';
  if (title && title.kind !== 'episode') {
    return { name: title.name || fallback, logo, episode: '', showName: '' };
  }
  const showId = title?.showId || card?.showId || facts.showId;
  const show = facts.show?.kind === 'show' && facts.show.id === showId ? facts.show : undefined;
  const showName = title?.showName || card?.showName || show?.name || '';
  const episode = pausedEpisodeLine(title) || (showName ? fallback : '');
  return { name: showName || episode || fallback, logo: showName ? logo || show?.logo || '' : '', episode, showName };
}

export function pausedEpisodeLine(title: EpisodeFacts | undefined): string {
  if (title?.kind !== 'episode') return '';
  const { name, seasonNumberLabel: season, episodeNumberLabel: episode } = title;
  if (season && episode) {
    return msg(name ? 'ui.sSeasonEEpisodeTitle' : 'calendar.episode', { season, episode, title: name });
  }
  return name;
}

/** Wall-clock timestamp if playback resumes now at the selected rate (media times are seconds). */
export function playbackEndsAt(now: number, position: number, duration: number, rate: number, live: boolean): number | undefined {
  if (live || ![now, position, duration, rate].every(Number.isFinite) || duration <= 0 || rate <= 0) return undefined;
  const end = now + Math.max(0, duration - Math.max(0, position)) / rate * 1000;
  return Math.abs(end) <= 8.64e15 ? end : undefined;
}
