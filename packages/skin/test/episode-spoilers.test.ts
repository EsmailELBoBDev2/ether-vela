import { expect, test } from 'bun:test';
import { card, storedPlayerSettings } from '@vela/core';
import { episodeSpoilerCard } from '../src/episode-spoilers';

const choices = { hideEpisodeStills: true, hideEpisodeSummaries: true, hideEpisodeNames: true };
const episode = {
  ...card({ id: 'e3', kind: 'episode', episodeNumber: 3, name: 'Pressure Drop', summary: '', genres: [], artwork: [] }, '', undefined, 800),
  summary: 'A surprise in the control room.',
  poster: '/poster', backdrop: '/backdrop', thumbnail: '/still', logo: '/logo',
};

test('spoiler choices default off and older or malformed settings keep that default', () => {
  for (const value of [null, { autoplayNext: true }, { episodeSpoilers: { hideEpisodeStills: 'true' } }]) {
    expect(storedPlayerSettings(value).episodeSpoilers).toEqual({
      hideEpisodeStills: false, hideEpisodeSummaries: false, hideEpisodeNames: false,
    });
  }
  expect(storedPlayerSettings({ episodeSpoilers: choices }).episodeSpoilers).toEqual(choices);
});

test('each spoiler choice filters its own display fields', () => {
  const defaults = storedPlayerSettings(null).episodeSpoilers;
  expect(episodeSpoilerCard(episode, defaults)).toBe(episode);
  expect(episodeSpoilerCard(episode, { ...defaults, hideEpisodeNames: true })).toEqual({ ...episode, name: 'Episode 3' });
  expect(episodeSpoilerCard(episode, { ...defaults, hideEpisodeSummaries: true })).toEqual({ ...episode, summary: '' });
  expect(episodeSpoilerCard(episode, { ...defaults, hideEpisodeStills: true })).toEqual({
    ...episode, poster: '', backdrop: '', thumbnail: '', logo: '', accent: '',
  });
});

test('played and in-progress episodes, and other title kinds, retain their original metadata', () => {
  for (const item of [{ ...episode, played: true }, { ...episode, progressSeconds: 1 }, { ...episode, kind: 'movie' }]) {
    expect(episodeSpoilerCard(item, choices)).toBe(item);
  }
});
