import { describe, expect, test } from 'bun:test';
import { detailModel } from '@vela/core';
import { detail as fixtureDetail } from '@vela/protocol/fixtures/catalogue';
import { SYMBOLS, viewBoxAspect } from '../src/icons';
import { accessor, collection, ratingIcon, type Env } from '../src/vocabulary';

const detailWith = (ratings: NonNullable<ReturnType<typeof fixtureDetail>>['title']['ratings']) => {
  const data = fixtureDetail('title-1-1')!;
  return detailModel({ ...data, title: { ...data.title, ratings } });
};

describe('title ratings vocabulary and canonical model', () => {
  test('orders canonically, hides TMDB when >=2 other sources exist, and exposes icons and accessible labels', () => {
    const detail = detailWith([
      { source: 'tmdb', kind: 'audience', value: 8.1, scale: 10 },
      { source: 'letterboxd', kind: 'audience', value: 4.5, scale: 5 },
      { source: 'metacritic', kind: 'critic', value: 83, scale: 100 },
      { source: 'imdb', kind: 'audience', value: 7.8, scale: 10 },
      { source: 'popcorn', kind: 'audience', value: 80, scale: 100, state: 'upright' },
      { source: 'tomatoes', kind: 'critic', value: 92, scale: 100, state: 'fresh' },
      { source: 'imdb', kind: 'audience', value: 11, scale: 10 }, // invalid: out of range
    ]);
    const env = { detail } as Env;
    const context = { index: 0 };
    const keys = ['source', 'label', 'value', 'score', 'state', 'icon', 'display', 'accessibleLabel', 'hasNext'];
    const items = collection('detail.ratings', context, env, 10);
    expect(items.map(item => keys.map(key => accessor(`rating.${key}`)!(item, env)))).toEqual([
      ['rt-critics', 'Tomatometer', '92%', '92', 'fresh', 'rating-tomato', '92%', 'Rotten Tomatoes critics 92 percent, fresh', 'true'],
      ['rt-audience', 'Audience', '80%', '80', 'upright', 'rating-popcorn', '80%', 'Rotten Tomatoes audience 80 percent, upright', 'true'],
      ['imdb', 'IMDb', '7.8', '78', '', 'rating-imdb', '7.8', 'IMDb 7.8', 'true'],
      ['metacritic', 'Metacritic', '83', '83', '', 'rating-metacritic-green', '83', 'Metacritic 83', 'true'],
      ['letterboxd', 'Letterboxd', '4.5', '90', '', 'rating-letterboxd', '4.5', 'Letterboxd 4.5', 'false'],
    ]);
    expect(accessor('detail.hasRatings')!(context, env)).toBe('true');

    const empty = { detail: detailModel(fixtureDetail('title-1-1')!) } as Env;
    expect(accessor('detail.hasRatings')!(context, empty)).toBe('false');
    expect(accessor('detail.hasRatings')!(context, {} as Env)).toBe('false');
    expect(collection('detail.ratings', context, empty, 10)).toEqual([]);
  });

  test('shows TMDB when alone or with one valid other source, ignoring invalid entries', () => {
    const solo = detailWith([{ source: 'tmdb', kind: 'audience', value: 7.3, scale: 10 }]);
    expect(solo.ratings.map(r => [r.source, r.value, ratingIcon(r)])).toEqual([
      ['tmdb', '7.3', 'rating-tmdb'],
    ]);

    const pair = detailWith([
      { source: 'tmdb', kind: 'audience', value: 6.3, scale: 10 },
      { source: 'tomatoes', kind: 'critic', value: 35, scale: 100, state: 'rotten' },
      { source: 'imdb', kind: 'audience', value: 12, scale: 10 }, // invalid, must not count toward hiding TMDB
      { source: 'metacritic', kind: 'critic', value: -5, scale: 100 }, // invalid
    ]);
    expect(pair.ratings.map(r => [r.source, r.value, ratingIcon(r)])).toEqual([
      ['rt-critics', '35%', 'rating-splat'],
      ['tmdb', '6.3', 'rating-tmdb'],
    ]);

    const triple = detailWith([
      { source: 'tmdb', kind: 'audience', value: 7.0, scale: 10 },
      { source: 'imdb', kind: 'audience', value: 7.4, scale: 10 },
      { source: 'letterboxd', kind: 'audience', value: 3.8, scale: 5 },
    ]);
    expect(triple.ratings.map(r => r.source)).toEqual(['imdb', 'letterboxd']);
  });

  test('resolves all Rotten Tomatoes critic and audience states, including stateless score thresholds', () => {
    const detail = detailWith([
      { source: 'tomatoes', kind: 'critic', value: 96, scale: 100, state: 'certified' },
      { source: 'tomatoes', kind: 'critic', value: 60, scale: 100 },
      { source: 'tomatoes', kind: 'critic', value: 59, scale: 100 },
      { source: 'tomatoes', kind: 'critic', value: 0, scale: 100, state: 'rotten' },
      { source: 'popcorn', kind: 'audience', value: 42, scale: 100, state: 'spilled' },
      { source: 'popcorn', kind: 'audience', value: 60, scale: 100 },
      { source: 'popcorn', kind: 'audience', value: 59, scale: 100 },
    ]);
    const env = { detail } as Env;
    const items = collection('detail.ratings', { index: 0 }, env, 10);
    expect(items.map(item => [
      accessor('rating.value')!(item, env),
      accessor('rating.icon')!(item, env),
      accessor('rating.accessibleLabel')!(item, env),
    ])).toEqual([
      ['96%', 'rating-certified', 'Rotten Tomatoes critics 96 percent, certified fresh'],
      ['60%', 'rating-tomato', 'Rotten Tomatoes critics 60 percent'],
      ['59%', 'rating-splat', 'Rotten Tomatoes critics 59 percent'],
      ['0%', 'rating-splat', 'Rotten Tomatoes critics 0 percent, rotten'],
      ['42%', 'rating-popcorn-spilled', 'Rotten Tomatoes audience 42 percent, spilled'],
      ['60%', 'rating-popcorn', 'Rotten Tomatoes audience 60 percent'],
      ['59%', 'rating-popcorn-spilled', 'Rotten Tomatoes audience 59 percent'],
    ]);
  });

  test('selects Metacritic colour bands cleanly at 39/40 and 60/61 boundaries', () => {
    const cases: [number, string][] = [
      [0, 'rating-metacritic-red'],
      [28, 'rating-metacritic-red'],
      [39, 'rating-metacritic-red'],
      [40, 'rating-metacritic-yellow'],
      [54, 'rating-metacritic-yellow'],
      [60, 'rating-metacritic-yellow'],
      [61, 'rating-metacritic-green'],
      [83, 'rating-metacritic-green'],
      [100, 'rating-metacritic-green'],
    ];
    for (const [score, expected] of cases) {
      expect(ratingIcon({ source: 'metacritic', label: 'Metacritic', value: String(score), score, state: '' })).toBe(expected);
    }
  });

  test('places unknown sources after canonical providers and falls back to label + value display', () => {
    const detail = detailWith([
      { source: 'cinemascore', kind: 'audience', value: 8.5, scale: 10 },
      { source: 'imdb', kind: 'audience', value: 7.5, scale: 10 },
    ]);
    const env = { detail } as Env;
    const items = collection('detail.ratings', { index: 0 }, env, 10);
    expect(items.map(item => [
      accessor('rating.source')!(item, env),
      accessor('rating.icon')!(item, env),
      accessor('rating.display')!(item, env),
      accessor('rating.accessibleLabel')!(item, env),
    ])).toEqual([
      ['imdb', 'rating-imdb', '7.5', 'IMDb 7.5'],
      ['cinemascore', '', 'cinemascore 8.5', 'cinemascore 8.5'],
    ]);
  });

  test('reads TMDB, IMDb and Letterboxd on their own scales whatever the server sends, and Trakt as a percent', () => {
    const detail = detailWith([
      { source: 'tmdb', kind: 'audience', value: 73, scale: 100 },
      { source: 'trakt', kind: 'audience', value: 81, scale: 100 },
      { source: 'letterboxd', kind: 'audience', value: 3.9, scale: 5 },
    ]);
    const env = { detail } as Env;
    const items = collection('detail.ratings', { index: 0 }, env, 10);
    expect(items.map(item => [accessor('rating.source')!(item, env), accessor('rating.display')!(item, env)])).toEqual([
      ['letterboxd', '3.9'],
      ['trakt', 'Trakt 81%'],
    ]);
    const tmdbOnly = { detail: detailWith([{ source: 'tmdb', kind: 'audience', value: 73, scale: 100 }]) } as Env;
    expect(collection('detail.ratings', { index: 0 }, tmdbOnly, 10).map(item => accessor('rating.display')!(item, tmdbOnly))).toEqual(['7.3']);
    const imdbOutOf100 = { detail: detailWith([{ source: 'imdb', kind: 'audience', value: 78, scale: 100 }]) } as Env;
    expect(collection('detail.ratings', { index: 0 }, imdbOutOf100, 10).map(item => accessor('rating.display')!(item, imdbOutOf100))).toEqual(['7.8']);
  });

  test('every rating symbol has valid layers and viewBoxAspect handles wide marks', () => {
    const ratingSymbols = [
      'rating-tomato', 'rating-splat', 'rating-certified',
      'rating-popcorn', 'rating-popcorn-spilled',
      'rating-imdb',
      'rating-metacritic-green', 'rating-metacritic-yellow', 'rating-metacritic-red',
      'rating-letterboxd', 'rating-tmdb',
    ];
    for (const name of ratingSymbols) {
      const spec = SYMBOLS[name];
      expect(spec).toBeDefined();
      expect(spec!.layers && spec!.layers.length).toBeGreaterThan(0);
    }
    expect(viewBoxAspect('0 0 24 24')).toBe(1);
    expect(viewBoxAspect(SYMBOLS['rating-imdb']!.viewBox)).toBeCloseTo(42 / 24, 5);
    expect(viewBoxAspect(SYMBOLS['rating-letterboxd']!.viewBox)).toBeCloseTo(38 / 24, 5);
    expect(viewBoxAspect(SYMBOLS['rating-tmdb']!.viewBox)).toBeCloseTo(44 / 24, 5);
  });
});
