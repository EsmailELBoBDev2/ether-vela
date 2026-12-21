import { msg, type Card } from '@vela/core';
import type { PlayerLook } from './look';

export function pausedInfoHeight(look: Pick<PlayerLook, 'size' | 'factLineHeight'>): number {
  return Math.max(look.size(17), look.factLineHeight) * 2 + look.size(18);
}

export function pausedInfoLayout(
  look: Pick<PlayerLook, 'size' | 'gutter'>,
  rowWidth: number,
  tabsWidth: number,
  clockWidth: number,
  inset: number,
  /** Measured single-line widths of the episode and stream lines (0 when a line is empty). */
  lines: { episode: number; stream: number } = { episode: 0, stream: 0 },
) {
  const fixedWidth = tabsWidth + clockWidth + inset;
  const metadataWidth = rowWidth - fixedWidth - inset - look.size(8);
  // Borrow from the outer gutters when the tab strip and clock alone need more room.
  const extraWidth = Math.min(look.gutter * 2, Math.max(0, fixedWidth - rowWidth));
  // A line shows inline only when it fits whole: "S2 · E1…" would name the wrong episode.
  // The stream line drops first, then the episode moves under the show name in the header.
  return {
    extraWidth,
    showEpisode: metadataWidth >= Math.max(look.size(44), Math.ceil(lines.episode)),
    showStream: metadataWidth >= Math.max(look.size(48), Math.ceil(lines.stream)),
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
