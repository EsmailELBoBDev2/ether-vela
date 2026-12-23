import { expect, jest, test } from 'bun:test';
import type { Card } from '../src/models';
import type { VelaState } from '../src/store';
import { Home } from '../src/store/home';
import { searchProgress } from '../src/store/search';
import { project } from '../src/store/home-progress';
import { Catalogue } from '../src/store/catalogue';
import type { Session } from '../src/store/session';
import { StateBox } from '../src/store/state';
import { detail, titles } from '../../protocol/fixtures/catalogue';
import { optimisticWatchState } from '../src/store/watch-state';

const card = (id: string): Card => ({
  id, kind: 'movie', name: id, summary: '', airDate: '', year: 2026, rating: '', durationSeconds: 3600,
  progressSeconds: 600, played: false, favorite: false, watchlisted: false, showId: '', showName: '', episodeContext: '',
  contextParts: [], seasonId: '', seasonNumber: 0, episodeNumber: 0, genres: [], durationLabel: '', yearLabel: '',
  progressLabel: '17%', seasonNumberLabel: '', episodeNumberLabel: '', facts: '', poster: '', backdrop: '', logo: '', accent: '', receipt: '',
});

function stateWithCards(): VelaState {
  const target = card('target');
  const keep = card('keep');
  return {
    watchlist: { count: 0, revision: 0 },
    home: { load: 'ready', error: '', slow: false, rowsLoading: [], moreRows: 'idle', value: {
      viewer: '', defaultSkinId: '', skins: [], hero: [target], heroActions: [], heroPreviewIds: [], previews: [], nextCursor: '',
      liveAvailable: false, libraryLiveAvailable: false, aiAvailable: false, descriptiveAvailable: false, trailerPreviewAvailable: false,
      rows: [{ id: 'continue', name: 'Continue Watching', purpose: 'continue', receipt: '', items: [target, keep], nextCursor: '', continuation: 'exhausted', previewOnFocus: false, presentation: '' }],
    } },
    titles: { target: { load: 'ready', error: '', value: { title: [target], episodes: [], related: [], nextUp: [], ratings: [], trailerId: '', trailerReady: false, themeMusicUrl: '', themeMusicExpiresAt: 0, mediaFacts: [], resumePosition: '', crew: [], crewPeople: [], canPlay: true, resumeSeconds: 600, seasons: [], extras: [], cast: [], castPeople: [], pending: [] } } },
    related: {}, rows: {}, library: {}, collections: {},
    search: { query: '', generation: 0, fast: { status: 'ready', items: [target], error: '', liveChannels: [], liveProgrammes: [] }, descriptive: { status: 'idle', items: [], error: '', canRetry: false }, ai: { status: 'idle', items: [], error: '' } },
  } as unknown as VelaState;
}

test('optimistic watch changes update detail, search and shelves and remove finished Continue Watching cards', () => {
  const state = stateWithCards();
  const next = optimisticWatchState(state, 'target', { played: true, favorite: true });
  expect(next.home.value!.rows[0]!.items.map(value => value.id)).toEqual(['keep']);
  expect(next.titles.target!.value!.title[0]).toMatchObject({ played: true, favorite: true, progressSeconds: 0 });
  expect(next.search.fast.items[0]).toMatchObject({ played: true, favorite: true, progressSeconds: 0 });
  expect(state.titles.target!.value!.title[0]!.played).toBe(false);
  const removed = optimisticWatchState(state, 'target', { continueWatching: false });
  expect(removed.home.value!.rows[0]!.items.map(value => value.id)).toEqual(['keep']);
});

test('a refused mutation restores an optimistically removed Continue Watching card', async () => {
  const state = stateWithCards();
  const box = new StateBox(state);
  let reject!: (reason: Error) => void;
  const pending = new Promise<never>((_resolve, no) => { reject = no; });
  const adapter = {
    titleActions: async () => ({ watched: true, favorite: true, watchlist: true, removeFromContinue: true, watch: card('target'), versions: [] }),
    setTitleWatch: () => pending,
  };
  const session = { onReset() {}, key: () => 'mutation-key', async ready() { return { adapter }; } };
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640);
  const mutation = catalogue.setTitleWatch('target', { continueWatching: false, played: true, favorite: true });
  await Promise.resolve();
  expect(box.get().home.value!.rows[0]!.items.map(value => value.id)).toEqual(['keep']);
  box.update('home', home => ({ ...home, progressRevision: 7, value: { ...home.value!,
    rows: home.value!.rows.map(row => ({ ...row, items: row.items.map(item => ({ ...item, favorite: true })) })),
  } }));
  box.update('titles', titles => ({ ...titles, target: { ...titles.target!, value: { ...titles.target!.value!,
    title: titles.target!.value!.title.map(item => ({ ...item, progressSeconds: 900, watchlisted: true })),
  } } }));
  reject(new Error('refused'));
  await expect(mutation).rejects.toThrow("That action couldn't be completed.");
  expect(box.get().home.progressRevision).toBe(7);
  expect(box.get().home.value!.rows[0]!.items.map(value => [value.id, value.favorite])).toEqual([['target', false], ['keep', true]]);
  expect(box.get().titles.target!.value!.title[0]).toMatchObject({
    played: false, favorite: false, watchlisted: true, progressSeconds: 900,
  });
});

test('an unlike takes the title out of the liked lists at once; a like waits for their next read', () => {
  const liked = (id: string) => ({ ...card(id), likedAt: '' });
  const state = { ...stateWithCards(), music: { liked: {
    track: { load: 'ready', error: '', value: { items: [liked('target'), liked('keep')], total: 140, cursor: 'next', more: true } },
    album: { load: 'ready', error: '', value: { items: [liked('album')], total: 1, cursor: '', more: false } },
  } } } as unknown as VelaState;
  const removed = optimisticWatchState(state, 'target', { favorite: false });
  expect(removed.music.liked.track!.value!.items.map(item => item.id)).toEqual(['keep']);
  expect(removed.music.liked.track!.value!.total).toBe(139);
  expect(removed.music.liked.album).toBe(state.music.liked.album);
  expect(state.music.liked.track!.value!.items).toHaveLength(2);
  expect(optimisticWatchState(state, 'target', { favorite: true }).music.liked).toBe(state.music.liked);
  expect(optimisticWatchState(state, 'other', { favorite: false }).music.liked).toBe(state.music.liked);
});

test.each([
  { watchlisted: true }, { watchlisted: false }, { favorite: true }, { favorite: false },
  { played: true }, { played: false }, { continueWatching: false as const },
])('a confirmed %j mutation triggers a fresh Home read', async change => {
  const box = new StateBox(stateWithCards());
  let accept!: () => void;
  let reads = 0;
  const pending = new Promise<void>(resolve => { accept = resolve; });
  const adapter = { titleActions: async () => null, setTitleWatch: () => pending };
  const session = { onReset() {}, key: () => 'mutation-key', async ready() { return { adapter }; } };
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640, {}, () => { reads++; });
  const mutation = catalogue.setTitleWatch('target', change);
  await Promise.resolve();
  expect(reads).toBe(0);
  accept();
  await mutation;
  expect(reads).toBe(1);
});

test('not interested removes the title from rows and clears its thumbs-up', () => {
  const state = stateWithCards();
  const liked = optimisticWatchState(state, 'target', { thumbsUp: true });
  const hidden = optimisticWatchState(liked, 'target', { notInterested: true });
  expect(hidden.home.value!.rows[0]!.items.map(card => card.id)).toEqual(['keep']);
  expect(hidden.titles.target!.value!.title[0]).toMatchObject({ notInterested: true, thumbsUp: false });
  const likedAgain = optimisticWatchState(hidden, 'target', { thumbsUp: true });
  expect(likedAgain.titles.target!.value!.title[0]).toMatchObject({ notInterested: false, thumbsUp: true });
});

test.each([
  [{ notInterested: false, thumbsUp: false }, { notInterested: true }],
  [{ notInterested: true, thumbsUp: false }, { thumbsUp: true }],
])('title feedback is rejected when the server does not advertise the action', async (features, change) => {
  const state = stateWithCards();
  const box = new StateBox(state);
  let writes = 0;
  const adapter = { titleActions: async () => features, setTitleWatch: async () => { writes++; } };
  const session = { onReset() {}, key: () => 'mutation-key', async ready() { return { adapter }; } };
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640);
  await expect(catalogue.setTitleWatch('target', change)).rejects.toThrow("That action couldn't be completed.");
  expect(writes).toBe(0);
  expect(box.get()).toBe(state);
});

test('reconciliation retries in the current epoch and cancels scheduled reads on reset', async () => {
  jest.useFakeTimers();
  const settle = async () => { for (let step = 0; step < 20; step++) await Promise.resolve(); };
  try {
    const id = titles[0]!.id;
    const state = stateWithCards();
    state.titles = { [id]: { ...state.titles.target!, value: { ...state.titles.target!.value!, title: [card(id)] } } };
    const box = new StateBox(state);
    let reset!: () => void;
    let reads = 0;
    const adapter = { async detail() { reads++; return detail(id); }, describe: async () => ({ features: {} }) };
    const session = {
      epoch: 1, onReset(fn: () => void) { reset = fn; },
      ready: async () => ({ adapter, images: async () => ({ origin: 'https://fixture.test' }) }),
    };
    const catalogue = new Catalogue(box, session as unknown as Session, () => 640);
    const watched = { titleId: id, positionSeconds: 900, finished: false, pending: true };
    catalogue.watched(watched);
    catalogue.reconcile(watched, () => { throw new Error('A stale read cannot settle the stop'); });
    await settle();
    jest.advanceTimersByTime(1999);
    expect(reads).toBe(1);
    jest.advanceTimersByTime(1);
    await settle();
    expect(reads).toBe(2);
    expect(jest.getTimerCount()).toBe(1);
    session.epoch++;
    reset();
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(15_000);
    await settle();
    expect(reads).toBe(2);
    expect(box.get().titles).toEqual({});
  } finally {
    jest.useRealTimers();
  }
});

test('marking unwatched immediately clears resume and Continue Watching across known episodes', () => {
  const state = stateWithCards();
  const detail = state.titles.target!.value!;
  detail.title = [{ ...card('target'), kind: 'episode', showId: 'show', seasonNumber: 1 }];
  state.home.value!.rows[0]!.items[0] = detail.title[0]!;
  for (const id of ['target', 'show', 'season']) {
    const next = optimisticWatchState(state, id, { played: false, ...(id === 'season' ? { season: { showId: 'show', seasonNumber: 1 } } : {}) });
    expect(next.home.value!.rows[0]!.items.map(value => value.id)).toEqual(['keep']);
    expect(next.titles.target!.value).toMatchObject({
      title: [{ played: false, progressSeconds: 0, progressLabel: '' }],
      resumeSeconds: 0, resumePosition: '',
    });
  }
});

test('a confirmed Continue removal names its change to Home', async () => {
  const box = new StateBox(stateWithCards());
  const adapter = { titleActions: async () => null, setTitleWatch: async () => undefined };
  const session = { epoch: 0, onReset() {}, key: () => 'k', check() {}, async ready() { return { adapter }; } };
  const told: unknown[] = [];
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640, {}, (id, change) => { told.push([id, change]); });
  await catalogue.setTitleWatch('keep', { continueWatching: false });
  expect(told).toEqual([['keep', { continueWatching: false }]]);
});

function watchHome(box: StateBox<VelaState>, session: unknown, held?: (id: string) => void, released?: (refused: boolean) => void) {
  const home = new Home(box, session as Session, () => 640);
  const prepare = home.operation.bind(home);
  home.operation = (id, change, next) => {
    const operation = prepare(id, change, next);
    if (operation.bounded) held?.(id);
    return { ...operation, settle(refused, state) {
      operation.settle(refused, state);
      if (operation.bounded) released?.(refused);
    } };
  };
  return home;
}

test('a Continue removal is held back in Home from before it is sent until Home has the confirmed removal, or until it was rolled back', async () => {
  for (const outcome of ['accepted', 'refused'] as const) {
    const box = new StateBox(stateWithCards());
    const events: string[] = [];
    const adapter = { titleActions: async () => null, setTitleWatch: async () => {
      events.push(`sent, Continue ${box.get().home.value!.rows[0]!.items.map(value => value.id)}`);
      if (outcome === 'refused') throw new Error('refused');
    } };
    const session = { epoch: 0, onReset() {}, key: () => 'k', check() {}, async ready() { return { adapter }; } };
    const home = watchHome(box, session,
      id => events.push(`held ${id}, Continue ${box.get().home.value!.rows[0]!.items.map(value => value.id)}`),
      () => events.push(`released keep, Continue ${box.get().home.value!.rows[0]!.items.map(value => value.id)}`));
    const catalogue = new Catalogue(box, session as unknown as Session, () => 640, {}, (id, change) => {
      events.push(`confirmed ${id} ${JSON.stringify(change)}`);
      if (id && change) home.changed(id, change);
    }, false, undefined, home);
    await catalogue.setTitleWatch('keep', { continueWatching: false }).catch(() => {});
    expect({ outcome, events }).toEqual({ outcome, events: outcome === 'accepted'
      ? ['held keep, Continue target,keep', 'sent, Continue target', 'confirmed keep {"continueWatching":false}', 'released keep, Continue target']
      : ['held keep, Continue target,keep', 'sent, Continue target', 'released keep, Continue target,keep'] });
  }
  // Only a Continue removal takes a hold.
  const held: string[] = [];
  const adapter = { titleActions: async () => null, setTitleWatch: async () => undefined };
  const session = { epoch: 0, onReset() {}, key: () => 'k', check() {}, async ready() { return { adapter }; } };
  const box = new StateBox(stateWithCards());
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640, {}, () => {}, false, undefined, watchHome(box, session, id => held.push(id)));
  await catalogue.setTitleWatch('keep', { played: true });
  expect(held).toEqual([]);
});

test('a Continue removal whose optimistic write a subscriber throws on still releases its hold in Home', async () => {
  const box = new StateBox(stateWithCards());
  let throwOnce = true;
  box.subscribe(() => { if (throwOnce) { throwOnce = false; throw new Error('subscriber'); } });
  let sent = 0;
  const adapter = { titleActions: async () => null, setTitleWatch: async () => { sent++; } };
  const session = { epoch: 0, onReset() {}, key: () => 'k', check() {}, async ready() { return { adapter }; } };
  const released: (boolean | undefined)[] = [];
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640, {}, () => {}, false, undefined, watchHome(box, session, undefined, refused => released.push(refused)));
  await expect(catalogue.setTitleWatch('keep', { continueWatching: false })).rejects.toThrow();
  expect({ sent, released }).toEqual({ sent: 0, released: [true] });
});

test('marking a show watched leaves its partly watched episode on Continue until confirmed, and a failure keeps it after a page was appended', async () => {
  const state = stateWithCards();
  const episode = { ...card('target'), kind: 'episode', showId: 'show', seasonNumber: 1 } as Card;
  state.home.value!.rows[0]!.items[0] = episode;
  const box = new StateBox(state);
  let reject!: (reason: Error) => void;
  const pending = new Promise<never>((_resolve, no) => { reject = no; });
  const adapter = { titleActions: async () => null, setTitleWatch: () => pending };
  const session = { onReset() {}, key: () => 'k', async ready() { return { adapter }; } };
  const catalogue = new Catalogue(box, session as unknown as Session, () => 640);
  const mutation = catalogue.setTitleWatch('show', { played: true });
  await Promise.resolve();
  box.update('home', home => ({ ...home, value: { ...home.value!, rows: home.value!.rows.map(row => ({ ...row, items: [...row.items, card('paged')] })) } }));
  reject(new Error('refused'));
  await expect(mutation).rejects.toThrow();
  expect(box.get().home.value!.rows[0]!.items.map(value => value.id)).toEqual(['target', 'keep', 'paged']);
});

test('marking Specials watched leaves an episode of another season (its own season id, no number) alone', () => {
  const state = stateWithCards();
  const other = { ...card('target'), kind: 'episode', showId: 'show', seasonId: 'season-2', seasonNumber: 0 } as Card;
  state.home.value!.rows[0]!.items[0] = other;
  const next = optimisticWatchState(state, 'specials', { played: true, season: { showId: 'show', seasonNumber: 0 } });
  expect(next.home.value!.rows[0]!.items.map(value => [value.id, value.progressSeconds])).toEqual([['target', 600], ['keep', 600]]);
});

test('the same stop projects detail, hero, Continue Watching and cached Search with the played runtime', () => {
  const state = stateWithCards();
  const box = new StateBox(state);
  const catalogue = new Catalogue(box, { onReset() {} } as unknown as Session, () => 640);
  const home = { ...state.home.value!, heroActions: [{
    heroId: 'target', targetId: 'target', targetKind: 'movie' as const, reason: 'resume' as const,
    reasonLabel: '', action: 'resume' as const, actionLabel: 'Resume', actionDetail: '', progress: 0,
  }] };
  const local = { titleId: 'target', positionSeconds: 840, durationSeconds: 12_840,
    finished: false, sequence: 2, pending: true };
  expect(catalogue.watched(local)).toBe(true);
  expect(catalogue.watched({ ...local, sequence: 1, positionSeconds: 120, pending: false })).toBe(false);
  const search = searchProgress(state.search, catalogue.progressCard);
  const shown = project(home, 0, new Map(), new Map([['target', local]]), new Map(), new Map());
  const detail = box.get().titles.target!.value!;
  expect(detail.resumeSeconds).toBe(840);
  expect(shown.heroActions[0]?.actionDetail).toContain('3 h 20 min');
  for (const card of [detail.title[0], shown.hero[0], shown.rows[0]?.items[0], search.fast.items[0]]) {
    expect(card).toMatchObject({ durationSeconds: 12_840, progressSeconds: 840, progressLabel: '7%' });
  }

  const saved = { ...local, positionSeconds: 0, played: false, pending: false };
  expect(catalogue.watched(saved)).toBe(true);
  expect(box.get().titles.target?.value?.resumeSeconds).toBe(0);
  expect(searchProgress(search, catalogue.progressCard).fast.items[0]?.progressSeconds).toBe(0);
  expect(project(shown, 0, new Map(), new Map([['target', saved]]), new Map(), new Map()).heroActions[0]?.action).toBe('play');
});
