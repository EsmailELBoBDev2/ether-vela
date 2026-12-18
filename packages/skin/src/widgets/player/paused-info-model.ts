import { msg, type Card } from '@vela/core';
import type { PlayerLook } from './look';

export function pausedInfoHeight(look: Pick<PlayerLook, 'size' | 'factLineHeight'>): number {
  return Math.max(look.size(17), look.factLineHeight) * 2 + look.size(18);
}

type EpisodeFacts = Pick<Card, 'kind' | 'name' | 'seasonNumberLabel' | 'episodeNumberLabel'>;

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
