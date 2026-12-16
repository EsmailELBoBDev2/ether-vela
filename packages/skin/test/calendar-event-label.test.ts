import { expect, test } from 'bun:test';
import { calendarEventText } from '../src/widgets/calendar/event-label';

test('Calendar announces the release and its status even when only the show fits on the chip', () => {
  const event = calendarEventText({
    title: { id: 'e9', kind: 'episode', name: 'Episode 9', summary: '', genres: [], artwork: [] },
    show: { id: 'show', name: 'Nocturne' },
    season: 1,
    episode: 9,
    episodeName: 'Episode 9',
    available: true,
    watched: true,
    badges: ['finale'],
  });
  expect(event.title).toBe('Nocturne');
  expect(event.badges).toEqual(['Finale']);
  expect(event.label('Thursday, December 17')).toBe(
    'Nocturne, S1 · E9, Episode 9, Thursday, December 17, Available now, Watched, Finale',
  );
});

test('Calendar gives a film a release label without an empty episode or badge', () => {
  const event = calendarEventText({
    title: { id: 'movie', kind: 'movie', name: 'Avengers: Doomsday', summary: '', genres: [], artwork: [] },
    available: false,
    watched: false,
  });
  expect(event.label('')).toBe('Avengers: Doomsday, Upcoming');
});
