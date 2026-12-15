import { afterEach, expect, test } from 'bun:test';
import { EtherAdapter } from '../../core/src/adapter/ether';
import { PlexAdapter } from '../../core/src/adapter/plex';
import { JellyfinAdapter } from '../../core/src/adapter/jellyfin';
import { nativeConnection } from '../../core/src/adapter/connection';
import { detailModel } from '../../core/src/discovery/models';
import { FakeCredentials, restoreFetch, routeFetch } from '../../core/test/helpers';
import { inlineSeason, seasonByKey, seriesDetail } from '../../../apps/vela/src/detail-season';
import { restartPlaybackArg } from '../src/restart-action';
import { accessor, collection, seasonDisplayName, type Env } from '../src/vocabulary';

afterEach(restoreFetch);
const base = { name: 'MobLand', summary: '', genres: [], artwork: [] };
const show = '000000000000000100071afd4990c7a6';
const s1 = '0000000000000001000aa87c81fa4461', s2 = '0000000000000001000aa87c81fa4462';
const e1 = '0000000000000001000e383b56893e11', e2 = 'season-two-episode';

for (const kind of ['ether', 'plex', 'jellyfin', 'emby'] as const) test(`${kind} adapter → display → environment → binding: season pages expose only their own episodes`, async () => {
  const credentials = new FakeCredentials();
  const season = (id: string, seasonNumber: number) => ({ ...base, id, kind: 'season', seasonNumber, episodeNumber: 0, showId: show });
  const episode = (id: string, seasonNumber: number) => ({ ...base, id, kind: 'episode', name: seasonNumber === 1 ? 'Stick or Twist' : 'Season two episode', seasonNumber, episodeNumber: 1, showId: show });
  const seasons = [season(s1, 1), season(s2, 2)];
  const detail = (title: object, extra: object = {}) => ({ title, extras: [], chapters: [], cast: [], ...extra });
  const origin = 'https://media.example';
  let adapter;
  if (kind === 'ether') {
    // Exact lab shape: opaque season ids, episode seasonNumber, no episode seasonId;
    // the show answer includes only season 1, and a season answer has no seasons array.
    routeFetch({
      [`GET /vela/v0/titles/${show}`]: detail({ ...base, id: show, kind: 'show' }, { seasons, episodes: [episode(e1, 1)] }),
      [`GET /vela/v0/titles/${s1}`]: detail(season(s1, 1), { episodes: [episode(e1, 1)] }),
      [`GET /vela/v0/titles/${s2}`]: detail(season(s2, 2), { episodes: [episode(e2, 2)] }),
    });
    adapter = new EtherAdapter(origin, credentials, 'test');
  } else if (kind === 'plex') {
    const ep = (id: string, number: number) => ({ ratingKey: id, type: 'episode', title: id, parentRatingKey: number === 1 ? s1 : s2, parentIndex: number, index: 1 });
    routeFetch({
      [`GET /library/metadata/${show}`]: { MediaContainer: { Metadata: [{ ratingKey: show, type: 'show', title: 'MobLand' }] } },
      [`GET /library/metadata/${show}/children`]: { MediaContainer: { Metadata: [{ ratingKey: s1, type: 'season', index: 1, thumb: '/season-poster', parentThumb: '/show-poster', leafCount: 1 }, { ratingKey: s2, type: 'season', index: 2, parentThumb: '/show-poster' }] } },
      [`GET /library/metadata/${show}/allLeaves`]: { MediaContainer: { Metadata: [ep(e1, 1), ep(e2, 2)] } },
      [`GET /library/metadata/${s1}`]: { MediaContainer: { Metadata: [{ ratingKey: s1, type: 'season', index: 1 }] } },
      [`GET /library/metadata/${s1}/children`]: { MediaContainer: { Metadata: [ep(e1, 1)] } },
      [`GET /library/metadata/${s2}`]: { MediaContainer: { Metadata: [{ ratingKey: s2, type: 'season', index: 2 }] } },
      [`GET /library/metadata/${s2}/children`]: { MediaContainer: { Metadata: [ep(e2, 2)] } },
    });
    adapter = new PlexAdapter({ origin, credentials, clientIdentifier: 'test' });
  } else {
    const ep = (id: string, n: number) => ({ Id: id, Type: 'Episode', Name: id, SeriesId: show, SeasonId: n === 1 ? s1 : s2, ParentIndexNumber: n, IndexNumber: 1 });
    routeFetch({
      [`GET /Users/viewer-1/Items/${show}`]: { Id: show, Type: 'Series', Name: 'MobLand' },
      [`GET /Shows/${show}/Seasons`]: { Items: [{ Id: s1, Type: 'Season', IndexNumber: 1, SeriesId: show, ImageTags: { Primary: 'own' }, SeriesPrimaryImageTag: 'parent', ChildCount: 1 }, { Id: s2, Type: 'Season', IndexNumber: 2, SeriesId: show, SeriesPrimaryImageTag: 'parent' }] },
      [`GET /Shows/${show}/Episodes`]: (r: import('../../core/test/helpers').Seen) => ({ Items: r.url.searchParams.get('SeasonId') === s1 ? [ep(e1, 1)] : r.url.searchParams.get('SeasonId') === s2 ? [ep(e2, 2)] : [ep(e1, 1), ep(e2, 2)] }),
      [`GET /Users/viewer-1/Items/${s1}`]: { Id: s1, Type: 'Season', Name: 'Season 1', SeriesId: show, IndexNumber: 1 },
      [`GET /Users/viewer-1/Items/${s2}`]: { Id: s2, Type: 'Season', Name: 'Season 2', SeriesId: show, IndexNumber: 2 },
      'GET /Shows/NextUp': { Items: [] },
    });
    adapter = kind === 'jellyfin' ? new JellyfinAdapter(origin, credentials) : nativeConnection({ id: 'emby', kind: 'emby', name: 'Emby', origin, basePath: '/' }, credentials, () => {}).adapter;
  }
  const model = detailModel(await adapter.detail(show));
  const initial = detailModel(await adapter.detail(s1));
  const picked = detailModel(await adapter.detail(s2));
  if (kind !== 'ether') {
    expect(model.seasons[0]?.itemCount).toBe(1);
    expect(model.seasons[0]?.poster).toContain(kind === 'plex' ? '/season-poster' : `/Items/${s1}/Images/Primary`);
    expect(model.seasons[1]?.poster).toContain(kind === 'plex' ? '/show-poster' : `/Items/${show}/Images/Primary`);
  }
  expect(inlineSeason(model)).toBe('');
  expect(seasonByKey(model, '@number:2')?.id).toBe(s2);
  expect(seasonByKey(model, 'stale-other-show')).toBeUndefined();
  for (const [detail, id, episode] of [[initial, s1, e1], [picked, s2, e2]] as const) {
    const env = { detail, season: '' } as Env;
    expect(detail.title[0]?.id).toBe(id);
    expect(collection('detail.episodes', { index: 0 }, env, 100).map(ctx => ctx.card!.id)).toEqual([episode]);
  }
});

test('a single-season show replaces its preview with the full season episode list', () => {
  const model = detailModel({ title: { ...base, id: show, kind: 'show' },
    seasons: [{ ...base, id: s1, kind: 'season', seasonNumber: 1 }],
    episodes: [{ ...base, id: e1, kind: 'episode', seasonNumber: 1 }], extras: [], cast: [], chapters: [], pending: ['episodes'] });
  expect(inlineSeason(model)).toBe(s1);
  expect(inlineSeason({ ...model, pending: ['seasons'] })).toBe('');
  const loaded = detailModel({ title: { ...base, id: s1, kind: 'season', seasonNumber: 1 },
    episodes: [e1, 'another'].map(id => ({ ...base, id, kind: 'episode', seasonNumber: 1 })), extras: [], chapters: [], cast: [] });
  const result = seriesDetail(model, loaded);
  expect(result?.episodes.map(episode => episode.id)).toEqual([e1, 'another']);
  expect(result?.pending).toEqual([]);
});

test('a series primary action plays or resumes the next episode', () => {
  const model = detailModel({ title: { ...base, id: show, kind: 'show' },
    episodes: [{ ...base, id: e1, kind: 'episode', seasonNumber: 1, episodeNumber: 1, durationSeconds: 1800 }],
    nextUp: { ...base, id: 's2e4', kind: 'episode', seasonNumber: 2, episodeNumber: 4, durationSeconds: 1800,
      watch: { positionSeconds: 300, played: false, favorite: false, watchlisted: false } },
    extras: [], cast: [], chapters: [] });
  const env = { detail: model, season: '' } as Env;
  expect(accessor('detail.canPlay')!({ index: 0 }, env)).toBe('true');
  expect(accessor('detail.id')!({ index: 0 }, env)).toBe('s2e4');
  expect(accessor('detail.playLabel')!({ index: 0 }, env)).toBe('Resume S2 · E4');
  expect(accessor('detail.hasResume')!({ index: 0 }, env)).toBe('true');
  expect(restartPlaybackArg('s2e4|source|audio', { index: 0 }, model)).toBe('s2e4|source|audio|0');
  expect(restartPlaybackArg(show, { index: 0 }, model)).toBeUndefined();
  expect(restartPlaybackArg('s2e4|||0', { index: 0 }, model)).toBeUndefined();
  const episode = { ...model, title: model.nextUp!, canPlay: true };
  expect(restartPlaybackArg('s2e4', { index: 0 }, episode)).toBe('s2e4|||0');

  const unstarted = { ...model, nextUp: [] };
  const fresh = { detail: unstarted, season: '' } as unknown as Env;
  expect(accessor('detail.id')!({ index: 0 }, fresh)).toBe(e1);
  expect(accessor('detail.playLabel')!({ index: 0 }, fresh)).toBe('Play S1 · E1');
  expect(restartPlaybackArg(e1, { index: 0 }, unstarted)).toBeUndefined();
});

test('episode identity survives reordering and differs across seasons at the same position', async () => {
  const { itemKey } = await import('../src/vocabulary');
  const card = detailModel({ title: { ...base, id: show, kind: 'show' }, episodes: [{ ...base, id: e1, kind: 'episode' }], extras: [], cast: [], chapters: [] }).episodes[0]!;
  expect(itemKey({ index: 0, card }, 'detail.episodes')).toBe(itemKey({ index: 20, card }, 'detail.episodes'));
  expect(itemKey({ index: 0, card }, 'detail.episodes')).not.toBe(itemKey({ index: 0, card: { ...card, id: e2 } }, 'detail.episodes'));
});

test('an already available Continue Watching cue chooses the progress season on older servers', () => {
  const model = detailModel({ title: { ...base, id: show, kind: 'show' }, seasons: [1,4].map(n => ({ ...base, id: `season-${n}`, kind: 'season', seasonNumber: n })), episodes: [{ ...base, id: e1, kind: 'episode', seasonNumber: 1, episodeNumber: 1 }], extras: [], cast: [], chapters: [] });
  const resume = { ...model.episodes[0]!, id: 's4e2', seasonId: '', seasonNumber: 4, progressSeconds: 80 };
  const detail = seriesDetail(model, undefined, resume);
  expect(accessor('detail.id')!({ index: 0 }, { detail, season: '' } as Env)).toBe('s4e2');
});

test('season poster labels keep the number when a season has a proper name', () => {
  const season = detailModel({ title: { ...base, id: show, kind: 'show' }, seasons: [
    { ...base, id: s1, kind: 'season', name: 'Borneo', seasonNumber: 1 },
    { ...base, id: s2, kind: 'season', name: 'Season 2', seasonNumber: 2 },
  ], extras: [], chapters: [], cast: [] }).seasons;
  expect(seasonDisplayName(season[0]!)).toBe('S1 · Borneo');
  expect(seasonDisplayName(season[1]!)).toBe('Season 2');
  const env = { detail: { ...detailModel({ title: { ...base, id: show, kind: 'show' }, extras: [], chapters: [], cast: [] }), seasons: season }, season: s1 } as Env;
  const choices = collection('detail.seasons', { index: 0 }, env, 100);
  expect(accessor('card.name')!(choices[0]!, env)).toBe('S1 · Borneo');
  expect(accessor('season.on')!(choices[0]!, env)).toBe('true');
});

test('season posters sort specials last and use parent artwork only when needed', () => {
  const art = (id: string) => ({ id, tag: '', kind: 'poster' as const, sizes: [{ width: 400, height: 600, url: `https://media.example/${id}` }] });
  const model = detailModel({
    title: { ...base, id: show, kind: 'show', artwork: [art('show')] },
    seasons: [
      { ...base, id: 'specials', kind: 'season', seasonNumber: 0, episodeCount: 0 },
      { ...base, id: s2, kind: 'season', seasonNumber: 2, airDate: '2024-01-03', artwork: [art('season-two')] },
      { ...base, id: s1, kind: 'season', seasonNumber: 1 },
    ],
    extras: [], cast: [], chapters: [],
  });
  expect(model.seasons.map(season => season.id)).toEqual([s1, s2, 'specials']);
  expect(model.seasons.map(season => season.poster)).toEqual(['https://media.example/show', 'https://media.example/season-two', 'https://media.example/show']);
  expect(model.seasons[1]?.year).toBe(2024);
  expect(model.seasons[2]?.itemCount).toBe(0);
});
