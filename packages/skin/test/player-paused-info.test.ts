import { expect, test } from 'bun:test';
import { time, withLocale } from '@vela/core';
import { pausedEpisodeLine, pausedInfoLayout, pausedTitle, playbackEndsAt } from '../src/widgets/player/paused-info-model';

const english = { locale: 'en', resolvedLocale: 'en', formatLocale: 'en-GB', timeZone: 'America/Toronto', utcOffset: -300 };

const playingEpisode = {
  id: 'episode', kind: 'episode', name: 'Episode title', showId: 'show', showName: 'Series title',
  logo: 'episode-logo', seasonNumberLabel: '2', episodeNumberLabel: '5',
};
const movie = {
  id: 'movie', kind: 'movie', name: 'Movie title', showId: '', showName: '',
  logo: 'movie-logo', seasonNumberLabel: '', episodeNumberLabel: '',
};

test('Info hugs the tabs when the episode is absent or too wide', () => {
  expect(pausedInfoLayout(286, 204, 0, 21, 32)).toEqual({ width: 204, extraWidth: 0, showEpisode: false });
  expect(pausedInfoLayout(286, 204, 61.1, 21, 32)).toEqual({ width: 204, extraWidth: 0, showEpisode: false });
  expect(pausedInfoLayout(286, 204, 61, 21, 32)).toEqual({ width: 286, extraWidth: 0, showEpisode: true });
  expect(pausedInfoLayout(286, 204, 59, 21, 32)).toEqual({ width: 284, extraWidth: 0, showEpisode: true });
});

test('only the tabs can borrow space from the outer gutters', () => {
  expect(pausedInfoLayout(286, 300, 59, 21, 32)).toEqual({ width: 300, extraWidth: 14, showEpisode: false });
  expect(pausedInfoLayout(286, 330, 59, 21, 32)).toEqual({ width: 318, extraWidth: 32, showEpisode: false });
});

test('Info can show an episode without a tab strip', () => {
  expect(pausedInfoLayout(286, 0, 87.5, 16, 32)).toEqual({ width: 104, extraWidth: 0, showEpisode: true });
  expect(pausedInfoLayout(286, 0, 0, 16, 32)).toEqual({ width: 0, extraWidth: 0, showEpisode: false });
});

test('the pause heading gives an episode its show identity and keeps the episode line', () => {
  withLocale(english, () => {
    expect(pausedTitle('episode', 'Now playing', { title: playingEpisode })).toEqual({
      name: 'Series title', logo: 'episode-logo', episode: 'S2 · E5 · Episode title', showName: 'Series title',
    });
    const title = { ...playingEpisode, logo: '' };
    expect(pausedTitle('episode', 'Now playing', { title })).toMatchObject({ name: 'Series title', logo: '' });
    const show = { id: 'show', kind: 'show', name: 'Series title', logo: 'show-logo' };
    expect(pausedTitle('episode', 'Now playing', { title: { ...title, showName: '' }, show }))
      .toMatchObject({ name: 'Series title', logo: 'show-logo' });
    expect(pausedTitle('episode', 'Now playing', { title, show: { ...show, id: 'other-show' } }).logo).toBe('');
  });
});

test('a paused movie uses its own name with or without a logo', () => {
  expect(pausedTitle('movie', 'Now playing', { title: movie }))
    .toMatchObject({ name: 'Movie title', logo: 'movie-logo', episode: '' });
  expect(pausedTitle('movie', 'Now playing', { title: { ...movie, logo: '' } }))
    .toMatchObject({ name: 'Movie title', logo: '', episode: '' });
});

test('the pause heading uses a matching playback card before detail arrives', () => {
  for (const title of [undefined, movie]) {
    expect(pausedTitle('episode', 'Episode from plan', { title, card: playingEpisode }))
      .toMatchObject({ name: 'Series title', logo: 'episode-logo' });
  }
  expect(pausedTitle('episode', 'Episode from plan', { title: movie, card: movie }))
    .toMatchObject({ name: 'Episode from plan', logo: '', episode: '' });
});

test('the pause episode line uses localized number labels and omits films', () => {
  const episode = { kind: 'episode' as const, name: 'Episode title', seasonNumberLabel: '2', episodeNumberLabel: '5' };
  withLocale(english, () => {
    expect(pausedEpisodeLine(episode)).toBe('S2 · E5 · Episode title');
    expect(pausedEpisodeLine({ ...episode, name: '' })).toBe('S2 · E5');
    expect(pausedEpisodeLine({ ...episode, seasonNumberLabel: '', episodeNumberLabel: '' })).toBe('Episode title');
    expect(pausedEpisodeLine({ ...episode, kind: 'movie' })).toBe('');
    expect(pausedEpisodeLine(undefined)).toBe('');
  });
});

test('the finish time crosses midnight in the viewer’s time zone at the selected playback rate', () => {
  const now = Date.parse('2026-12-18T04:58:00Z');
  const end = playbackEndsAt(now, 600, 1080, 2, false);
  expect(end).toBe(Date.parse('2026-12-18T05:02:00Z'));
  withLocale(english, () => {
    expect(time(now)).toBe('23:58');
    expect(time(end!)).toMatch(/^0{1,2}:02$/);
  });
  expect(playbackEndsAt(now, 600, 1080, 0.5, false)).toBe(now + 16 * 60_000);
  expect(playbackEndsAt(now, 1100, 1080, 1, false)).toBe(now);
});

test('live or unavailable playback timing does not predict a finish', () => {
  const now = Date.parse('2026-12-18T04:58:00Z');
  expect(playbackEndsAt(now, 50, 1800, 1, true)).toBeUndefined();
  expect(playbackEndsAt(now, 50, 0, 1, false)).toBeUndefined();
  expect(playbackEndsAt(now, 50, Infinity, 1, false)).toBeUndefined();
  expect(playbackEndsAt(now, 50, 1800, 0, false)).toBeUndefined();
});
