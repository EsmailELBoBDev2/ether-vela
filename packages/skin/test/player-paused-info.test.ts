import { expect, test } from 'bun:test';
import { time, withLocale } from '@vela/core';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';
import { tvControlScale } from '../src/tv-scale';
import { pausedEpisodeLine, pausedInfoLayout, pausedTitle, playbackEndsAt } from '../src/widgets/player/paused-info-model';
import { present } from '../src/widgets/player/present';

const english = { locale: 'en', resolvedLocale: 'en', formatLocale: 'en-GB', timeZone: 'America/Toronto', utcOffset: -300 };

const playingEpisode = {
  id: 'episode', kind: 'episode', name: 'Episode title', showId: 'show', showName: 'Series title',
  logo: 'episode-logo', seasonNumberLabel: '2', episodeNumberLabel: '5',
};
const movie = {
  id: 'movie', kind: 'movie', name: 'Movie title', showId: '', showName: '',
  logo: 'movie-logo', seasonNumberLabel: '', episodeNumberLabel: '',
};

test.each([
  { layout: '320-point phone portrait', rowWidth: 288, scale: 1, extraWidth: 14, showEpisode: false, showStream: false },
  { layout: '390-point phone portrait', rowWidth: 358, scale: 1, extraWidth: 0, showEpisode: false, showStream: false },
  { layout: 'phone landscape', rowWidth: 812, scale: 1, extraWidth: 0, showEpisode: true, showStream: true },
  { layout: 'tablet', rowWidth: 736, scale: 1, extraWidth: 0, showEpisode: true, showStream: true },
  { layout: 'TV', rowWidth: 912, scale: tvControlScale(540), extraWidth: 0, showEpisode: true, showStream: true },
])('paused Info allocation at $layout width', ({ rowWidth, scale, extraWidth, showEpisode, showStream }) => {
  const look = { size: (px: number) => Math.round(px * scale), gutter: 16 };
  expect(pausedInfoLayout(look, rowWidth, look.size(204), look.size(90), look.size(8)))
    .toEqual({ extraWidth, showEpisode, showStream });
});

test('as the measured clock grows, stream detail disappears before the episode moves to the header', () => {
  const look = { size: (px: number) => Math.round(px * tvControlScale(540)), gutter: 16 };
  const inset = look.size(8);
  const rowWidth = 204 + 90 + inset * 3 + look.size(48);
  expect(pausedInfoLayout(look, rowWidth, 204, 90, inset)).toMatchObject({ showEpisode: true, showStream: true });
  expect(pausedInfoLayout(look, rowWidth, 204, 91, inset)).toMatchObject({ showEpisode: true, showStream: false });
  expect(pausedInfoLayout(look, rowWidth, 204, 95, inset)).toMatchObject({ showEpisode: false, showStream: false });
});

test('an inline line shows only when it fits whole, so a squeezed episode moves to the header', () => {
  const look = { size: (px: number) => px, gutter: 16 };
  // iPhone 12 portrait as measured: 358 row, 185 tabs, 80 clock, 8 inset leaves 61 points.
  const layout = (episode: number, stream: number) => pausedInfoLayout(look, 358, 185, 80, 8, { episode, stream });
  expect(layout(140, 120)).toMatchObject({ showEpisode: false, showStream: false });
  expect(layout(58, 120)).toMatchObject({ showEpisode: true, showStream: false });
  expect(layout(58, 49.4)).toMatchObject({ showEpisode: true, showStream: true });
  expect(layout(0, 0)).toMatchObject({ showEpisode: true, showStream: true });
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

test('pause chips follow the confirmed stream selections and combine plan and engine metadata', () => {
  const plan = {
    sessionId: 'session', sourceGeneration: 1, seekGeneration: 1, selectedPathId: 'direct', paths: [],
    audioTracks: [
      { id: 'a1', language: 'en', codec: 'eac3', channels: 6 },
      { id: 'a2', language: 'fr', codec: 'aac' },
    ],
    subtitleTracks: [{ id: 's1', language: 'en', codec: 'cea-608' }],
    selectedAudioTrackId: 'a2', selectedSubtitleTrackId: 's1',
  } as unknown as PlaybackPlan;
  const snapshot = {
    sessionId: 'session', sourceGeneration: 1, seekGeneration: 1, state: 'paused', capabilities: {},
    audioTrackId: 'a1', pendingAudioTrackId: 'a2', audioTracks: [{ id: 'a1', label: 'Track 1' }],
    subtitleTrackId: 's1', pendingSubtitleTrackId: null, subtitleTracks: [],
  } as unknown as Snapshot;
  withLocale(english, () => {
    expect(present(plan, snapshot).pausedStreams).toEqual({ audio: 'English 5.1 · EAC3', subtitle: 'English CC' });
    expect(present(plan, { ...snapshot, audioTrackId: 'a2', subtitleTrackId: null, pendingSubtitleTrackId: 's1' }).pausedStreams)
      .toEqual({ audio: 'French · AAC', subtitle: 'Subtitles off' });
    expect(present(plan, { ...snapshot, subtitleTrackId: 'unreported' }).pausedStreams?.subtitle).toBe('');
    expect(present(plan, { ...snapshot, state: 'playing' }).pausedStreams).toBeUndefined();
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
