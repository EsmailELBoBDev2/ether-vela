import { expect, test } from 'bun:test';
import type * as V from '../src/wire';
import { advertise } from '../src/adapter/advertise';
import type { ServerAdapter, ServerDescription } from '../src/adapter';

const on: V.Feature = { available: true };
const description = { features: { favoritesList: on, lyrics: on, playContexts: on } } as unknown as ServerDescription;

test('music features reach the app only when the adapter can call them', () => {
  const music = { favoriteTitles() {}, titleLyrics() {}, recentPlayContexts() {} } as unknown as ServerAdapter;
  const plain = {} as unknown as ServerAdapter;
  const offered = advertise(music, description).features;
  expect([offered.favoritesList, offered.lyrics, offered.playContexts]).toEqual([on, on, on]);
  const withheld = advertise(plain, description).features;
  expect([withheld.favoritesList, withheld.lyrics, withheld.playContexts]).toEqual([undefined, undefined, undefined]);
});

test('queued playback (gapless next-track sessions) reaches the app when the server states it', () => {
  const stated = { features: { queuedPlayback: on } } as unknown as ServerDescription;
  expect(advertise({} as unknown as ServerAdapter, stated).features.queuedPlayback).toEqual(on);
  expect(advertise({} as unknown as ServerAdapter, description).features.queuedPlayback).toBeUndefined();
});

test('loudness (levelling and AutoMix markers) reaches the app as the server states it, sub-flags kept', () => {
  const loudness = { available: true, album: true, fades: false };
  const stated = { features: { loudness } } as unknown as ServerDescription;
  expect(advertise({} as unknown as ServerAdapter, stated).features.loudness).toEqual(loudness);
  expect(advertise({} as unknown as ServerAdapter, description).features.loudness).toBeUndefined();
});

test('title feedback and subtitle search keep their advertised options only with adapter support', () => {
  const notInterested = { available: true, thumbsUp: true };
  const subtitleSearch = { available: true, languages: ['en', 'pt-BR'] };
  const stated = { features: { notInterested, subtitleSearch } } as unknown as ServerDescription;
  const adapter = {
    titleActions() {}, setTitleWatch() {}, subtitleLanguages() {}, searchSubtitles() {}, downloadSubtitle() {},
  } as unknown as ServerAdapter;
  expect(advertise(adapter, stated).features).toMatchObject({ notInterested, subtitleSearch });
  const unsupported = advertise({ searchSubtitles() {} } as unknown as ServerAdapter, stated).features;
  expect(unsupported.notInterested).toBeUndefined();
  expect(unsupported.subtitleSearch).toBeUndefined();
});
