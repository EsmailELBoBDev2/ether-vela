import { msg, number, type CalendarItem } from '@vela/core';

type EventLabelFacts = Pick<CalendarItem, 'show' | 'title' | 'season' | 'episode' | 'episodeName' | 'available' | 'watched' | 'badges'>;

export function calendarEventText(event: EventLabelFacts) {
  const title = event.show?.name ?? event.title.name;
  const episode = event.season == null ? '' : event.episode == null
    ? msg('calendar.season', { season: number(event.season) })
    : msg('calendar.episode', { season: number(event.season), episode: number(event.episode) });
  const availability = msg(event.available ? 'calendar.available' : 'calendar.upcoming');
  const watched = event.watched ? msg('calendar.watched') : '';
  const badges = (event.badges ?? []).map(badge => ['new', 'premiere', 'finale'].includes(badge) ? msg(`calendar.badge.${badge}`) : badge);
  const label = (when: string) => [title, episode, event.episodeName, when, availability, watched, ...badges].filter(Boolean).join(', ');
  return { title, episode, availability, watched, badges, label };
}
