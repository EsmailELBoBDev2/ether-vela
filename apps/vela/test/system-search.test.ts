import { describe, expect, test } from 'bun:test';
import { START_WAIT_MS } from '@vela/skin/src/widgets/player/start-failure';
import { createSystemSearch, fieldSeed, searchLinkTerm, viewerSettled, type SearchGate, type SystemSearch, type ViewerChoice } from '../src/system-search';

const ready: SearchGate = { phase: 'signed-in', interactive: true, viewerSettled: true, pathname: '/', now: 0 };

describe('a search term from the system', () => {
  test('opens Search at once when the app can search', () => {
    const search = createSystemSearch();
    search.deliver('  the matrix ');
    expect(search.next(ready)).toEqual({ open: 'the matrix' });
    expect(search.next(ready)).toBeUndefined();
  });

  test('a blank term opens Search as it is', () => {
    const search = createSystemSearch();
    search.deliver('');
    expect(search.next({ ...ready, pathname: '/library/movies' })).toEqual({ open: '' });
  });

  test('cold start: waits through the launch and sign-in restore, then opens', () => {
    const search = createSystemSearch();
    // Delivered before React was up: the native side kept it and handed it over on start.
    search.deliver('dune');
    expect(search.next({ ...ready, phase: 'starting', interactive: false, viewerSettled: false })).toBeUndefined();
    expect(search.next({ ...ready, phase: 'signed-in', interactive: false })).toBeUndefined();
    expect(search.next(ready)).toEqual({ open: 'dune' });
  });

  test('signed out: waits on the sign-in screens and opens once signed in', () => {
    const search = createSystemSearch();
    search.deliver('alien');
    expect(search.next({ ...ready, phase: 'signed-out', viewerSettled: false, pathname: '/sign-in' })).toBeUndefined();
    expect(search.next({ ...ready, phase: 'signed-out', viewerSettled: false, pathname: '/connect' })).toBeUndefined();
    // Signed in, but the sign-in route has not yet returned to where it was going.
    expect(search.next({ ...ready, pathname: '/sign-in' })).toBeUndefined();
    expect(search.next(ready)).toEqual({ open: 'alien' });
  });

  test('signed out: leaving the app before signing in drops the term', () => {
    const search = createSystemSearch();
    search.deliver('alien');
    expect(search.next({ ...ready, phase: 'signed-out', viewerSettled: false, pathname: '/sign-in' })).toBeUndefined();
    search.background();
    expect(search.next(ready)).toBeUndefined();
  });

  test('an unreachable server keeps the term waiting', () => {
    const search = createSystemSearch();
    search.deliver('heat');
    expect(search.next({ ...ready, phase: 'offline', viewerSettled: false })).toBeUndefined();
    expect(search.next(ready)).toEqual({ open: 'heat' });
  });

  test('profile switch: waits while a viewer is being chosen and opens for the one chosen', () => {
    const search = createSystemSearch();
    const owners: string[] = [];
    let owner = 'viewer-a';
    const step = (gate: SearchGate) => {
      const next = search.next(gate);
      if (next && next !== 'drop') owners.push(owner);
      return next;
    };
    search.deliver('arrival');
    // "Who's watching?" (or a profile PIN) is up: the term is not searched for the old viewer.
    expect(step({ ...ready, viewerSettled: false })).toBeUndefined();
    owner = 'viewer-b';
    expect(step(ready)).toEqual({ open: 'arrival' });
    expect(owners).toEqual(['viewer-b']);
  });

  test('during playback or an interactive app a term opens Search over it; an empty one does nothing', () => {
    const playing = ['/watch/title-1', '/disc/title-2', '/multiview', '/play/app/counter'];
    const cases: [string, string, ReturnType<SystemSearch['next']>][] = [
      ...playing.map(pathname => ['jaws', pathname, { open: 'jaws' }] as [string, string, ReturnType<SystemSearch['next']>]),
      ...playing.map(pathname => ['  ', pathname, 'drop'] as [string, string, ReturnType<SystemSearch['next']>]),
      ['jaws', '/', { open: 'jaws' }],
      ['', '/', { open: '' }],
      ['', '/library/movies', { open: '' }],
    ];
    for (const [term, pathname, step] of cases) {
      const search = createSystemSearch();
      search.deliver(term);
      // A watch whose playback is under way (a watch still starting is below).
      const watchPlayback = pathname.startsWith('/watch/') ? 'playing' : undefined;
      expect([term, pathname, search.next({ ...ready, pathname, watchPlayback })]).toEqual([term, pathname, step]);
      // Nothing is kept for later: an empty term during playback does not open Search when it ends.
      expect(search.next(ready)).toBeUndefined();
    }
  });

  test('a term during playback still waits for a viewer being chosen', () => {
    const search = createSystemSearch();
    search.deliver('jaws');
    expect(search.next({ ...ready, viewerSettled: false, pathname: '/watch/title-1', watchPlayback: 'playing' })).toBeUndefined();
    expect(search.next({ ...ready, pathname: '/watch/title-1', watchPlayback: 'playing' })).toEqual({ open: 'jaws' });
  });

  test('a term from a search link waits through sign-in and a viewer choice the same way', () => {
    const search = createSystemSearch();
    search.deliver('alien');
    expect(search.next({ ...ready, phase: 'starting', interactive: false, viewerSettled: false })).toBeUndefined();
    expect(search.next({ ...ready, phase: 'signed-out', viewerSettled: false, pathname: '/sign-in' })).toBeUndefined();
    expect(search.next({ ...ready, viewerSettled: false })).toBeUndefined();
    expect(search.next(ready)).toEqual({ open: 'alien' });
  });

  test('the latest term wins while waiting', () => {
    const search = createSystemSearch();
    search.deliver('one');
    search.deliver('two');
    expect(search.next({ ...ready, phase: 'starting' })).toBeUndefined();
    expect(search.next(ready)).toEqual({ open: 'two' });
  });

  test('listeners hear each delivery', () => {
    const search = createSystemSearch();
    let heard = 0;
    const stop = search.subscribe(() => heard++);
    search.deliver('a');
    stop();
    search.deliver('b');
    expect(heard).toBe(1);
  });
});

describe('a term while a watch is still starting', () => {
  const watch = '/watch/title-1';
  // Where the app is, with what the watch's player last reported (undefined: nothing yet, e.g. no plan).
  const at: Record<string, Partial<SearchGate>> = {
    none: { pathname: '/' },
    'title page': { pathname: '/title/title-1' },
    'pushed, nothing reported': { pathname: watch },
    idle: { pathname: watch, watchPlayback: 'idle' },
    loading: { pathname: watch, watchPlayback: 'loading' },
    buffering: { pathname: watch, watchPlayback: 'buffering' },
    recovering: { pathname: watch, watchPlayback: 'recovering' },
    playing: { pathname: watch, watchPlayback: 'playing' },
    paused: { pathname: watch, watchPlayback: 'paused' },
    failed: { pathname: watch, watchPlayback: 'failed' },
    ended: { pathname: watch, watchPlayback: 'ended' },
    disc: { pathname: '/disc/title-2' },
    multiview: { pathname: '/multiview' },
    'interactive app': { pathname: '/play/app/counter' },
  };
  const gate = (where: string): SearchGate => ({ ...ready, ...at[where] });
  type Step = ReturnType<SystemSearch['next']>;

  test('one term: held while the watch starts, opened over playing or paused playback; empty does nothing', () => {
    const held = undefined;
    const cases: [string, Step, Step][] = [
      // where, a term with text, an empty term
      ['none', { open: 'jaws' }, { open: '' }],
      ['title page', { open: 'jaws' }, { open: '' }],
      ['pushed, nothing reported', held, 'drop'],
      ['idle', held, 'drop'],
      ['loading', held, 'drop'],
      ['buffering', held, 'drop'],
      ['recovering', held, 'drop'],
      ['failed', held, 'drop'],
      ['ended', held, 'drop'],
      ['playing', { open: 'jaws' }, 'drop'],
      ['paused', { open: 'jaws' }, 'drop'],
      // Players that report no start: as before, at once.
      ['disc', { open: 'jaws' }, 'drop'],
      ['multiview', { open: 'jaws' }, 'drop'],
      ['interactive app', { open: 'jaws' }, 'drop'],
    ];
    for (const [where, text, empty] of cases) {
      for (const [term, step] of [['jaws', text], ['  ', empty]] as const) {
        const search = createSystemSearch();
        search.deliver(term);
        expect([where, term, search.next(gate(where))]).toEqual([where, term, step]);
      }
    }
  });

  test('order, replacement and backgrounding', () => {
    type Action = ['deliver', string] | ['at', string, Step] | ['background'];
    const cases: [string, Action[]][] = [
      ['held until playing', [['deliver', 'jaws'], ['at', 'pushed, nothing reported', undefined], ['at', 'loading', undefined],
        ['at', 'playing', { open: 'jaws' }], ['at', 'playing', undefined]]],
      ['held until paused', [['deliver', 'jaws'], ['at', 'loading', undefined], ['at', 'paused', { open: 'jaws' }]]],
      ['a failed start keeps it until the player is gone', [['deliver', 'jaws'], ['at', 'loading', undefined],
        ['at', 'failed', undefined], ['at', 'none', { open: 'jaws' }]]],
      ['Back before the player was ready: opens where the viewer went', [['deliver', 'jaws'],
        ['at', 'pushed, nothing reported', undefined], ['at', 'title page', { open: 'jaws' }]]],
      ['a newer term replaces a held one', [['deliver', 'jaws'], ['at', 'loading', undefined], ['deliver', 'alien'],
        ['at', 'loading', undefined], ['at', 'playing', { open: 'alien' }], ['at', 'none', undefined]]],
      ['an empty term leaves a held one held', [['deliver', 'jaws'], ['at', 'loading', undefined], ['deliver', ''],
        ['at', 'loading', undefined], ['at', 'playing', { open: 'jaws' }]]],
      ['text then empty before the queue looks', [['deliver', 'jaws'], ['deliver', ''], ['at', 'loading', undefined],
        ['at', 'playing', { open: 'jaws' }]]],
      ['empty then text before the queue looks', [['deliver', ''], ['deliver', 'jaws'], ['at', 'loading', undefined],
        ['at', 'playing', { open: 'jaws' }]]],
      ['an empty term first, then one with text', [['deliver', ''], ['at', 'loading', 'drop'], ['deliver', 'jaws'],
        ['at', 'loading', undefined], ['at', 'playing', { open: 'jaws' }]]],
      ['an empty term is not kept for after the player', [['deliver', ''], ['at', 'loading', 'drop'], ['at', 'none', undefined]]],
      ['off a player the latest term wins, empty too', [['deliver', 'jaws'], ['deliver', ''], ['at', 'none', { open: '' }]]],
      ['backgrounding drops a held term', [['deliver', 'jaws'], ['at', 'loading', undefined], ['background'],
        ['at', 'playing', undefined], ['at', 'none', undefined]]],
      ['a term after backgrounding is held again', [['deliver', 'jaws'], ['at', 'loading', undefined], ['background'],
        ['deliver', 'alien'], ['at', 'loading', undefined], ['at', 'playing', { open: 'alien' }]]],
    ];
    for (const [name, actions] of cases) {
      const search = createSystemSearch();
      actions.forEach((action, index) => {
        if (action[0] === 'deliver') search.deliver(action[1]);
        else if (action[0] === 'background') search.background();
        else expect([name, index, search.next(gate(action[1]))]).toEqual([name, index, action[2]]);
      });
    }
  });

  test('the hold is bounded: a start that neither plays nor ends drops the term after the player\'s own wait', () => {
    const search = createSystemSearch();
    search.deliver('jaws');
    expect(search.heldUntil(0)).toBeUndefined();
    expect(search.next({ ...gate('loading'), now: 1_000 })).toBeUndefined();
    expect(search.heldUntil(1_000)).toBe(1_000 + START_WAIT_MS);
    // A newer term is held from the first one's start, not longer.
    search.deliver('alien');
    expect(search.next({ ...gate('failed'), now: 1_000 + START_WAIT_MS - 1 })).toBeUndefined();
    expect(search.next({ ...gate('failed'), now: 1_000 + START_WAIT_MS })).toBe('drop');
    expect(search.heldUntil(1_000 + START_WAIT_MS)).toBeUndefined();
    // Nothing is kept for later: Search does not open when the player plays or goes.
    expect(search.next({ ...gate('playing'), now: 1_000 + START_WAIT_MS + 1 })).toBeUndefined();
    expect(search.next({ ...gate('none'), now: 1_000 + START_WAIT_MS + 2 })).toBeUndefined();
  });

  test('before the bound, playback under way or the player leaving opens the term', () => {
    for (const [where, step] of [['playing', { open: 'jaws' }], ['paused', { open: 'jaws' }], ['none', { open: 'jaws' }],
      ['title page', { open: 'jaws' }], ['loading', 'drop']] as const) {
      const search = createSystemSearch();
      search.deliver('jaws');
      expect(search.next({ ...gate('loading'), now: 0 })).toBeUndefined();
      expect([where, search.next({ ...gate(where), now: START_WAIT_MS - 1 })])
        .toEqual([where, where === 'loading' ? undefined : step]);
      if (where === 'loading') expect(search.next({ ...gate(where), now: START_WAIT_MS })).toEqual(step);
    }
  });

  test('the bound starts again for a term after backgrounding, and ends with the step', () => {
    const search = createSystemSearch();
    search.deliver('jaws');
    expect(search.next({ ...gate('loading'), now: 0 })).toBeUndefined();
    search.background();
    expect(search.heldUntil(1)).toBeUndefined();
    search.deliver('alien');
    expect(search.next({ ...gate('loading'), now: 20_000 })).toBeUndefined();
    expect(search.next({ ...gate('loading'), now: 20_000 + START_WAIT_MS - 1 })).toBeUndefined();
    expect(search.next({ ...gate('playing'), now: 20_001 })).toEqual({ open: 'alien' });
    expect(search.heldUntil(20_001)).toBeUndefined();
  });

  test('once playback is under way the bound no longer applies: a term waiting for a viewer is kept', () => {
    const search = createSystemSearch();
    search.deliver('jaws');
    expect(search.next({ ...gate('loading'), now: 0 })).toBeUndefined();
    expect(search.next({ ...gate('playing'), viewerSettled: false, now: 1_000 })).toBeUndefined();
    expect(search.heldUntil(1_000)).toBeUndefined();
    expect(search.next({ ...gate('playing'), now: START_WAIT_MS + 5 })).toEqual({ open: 'jaws' });
  });

  test('a held term still waits for a viewer being chosen once playback is under way', () => {
    const search = createSystemSearch();
    search.deliver('jaws');
    expect(search.next(gate('loading'))).toBeUndefined();
    expect(search.next({ ...gate('playing'), viewerSettled: false })).toBeUndefined();
    expect(search.next(gate('playing'))).toEqual({ open: 'jaws' });
  });
});

describe('a settled viewer', () => {
  const settled: ViewerChoice = { viewerId: 'viewer-a', pickerOpen: false, profileList: false, plexSwitching: false,
    addingViewer: false, groupOfferPending: false, groupOfferDue: false };

  test('is an active viewer with none being chosen', () => {
    expect(viewerSettled(settled)).toBe(true);
    const unsettled: [string, Partial<ViewerChoice>][] = [
      ['no viewer yet', { viewerId: '' }],
      ['"Who\'s watching?" open, prompted or opened by the viewer', { pickerOpen: true }],
      ['a server\'s profile list or PIN', { profileList: true }],
      ['a Plex profile switch', { plexSwitching: true }],
      ['a viewer being added', { addingViewer: true }],
      ['just signed in: still reading whether to offer "Who\'s watching?"', { groupOfferPending: true }],
      ['"Who\'s watching?" offered but not open yet', { groupOfferDue: true }],
    ];
    for (const [, change] of unsettled) expect(viewerSettled({ ...settled, ...change })).toBe(false);
  });

  test('signed out: the term waits through sign-in and the offered profile choice, then opens for the chosen viewer', () => {
    const search = createSystemSearch();
    const gate = (choice: Partial<ViewerChoice>, phase: SearchGate['phase'] = 'signed-in', pathname = '/') =>
      search.next({ phase, interactive: true, pathname, now: 0, viewerSettled: viewerSettled({ ...settled, ...choice }) });
    search.deliver('arrival');
    expect(gate({ viewerId: '' }, 'signed-out', '/sign-in')).toBeUndefined();
    expect(gate({ viewerId: 'viewer-a', groupOfferPending: true })).toBeUndefined();
    expect(gate({ viewerId: 'viewer-a', groupOfferDue: true })).toBeUndefined();
    expect(gate({ viewerId: 'viewer-a', pickerOpen: true })).toBeUndefined();
    expect(gate({ viewerId: 'viewer-b' })).toEqual({ open: 'arrival' });
  });
});

describe('search links', () => {
  test('carry their term', () => {
    expect(searchLinkTerm('vela://search?q=the%20matrix')).toBe('the matrix');
    expect(searchLinkTerm('vela:///search?q=star+wars&x=1')).toBe('star wars');
    expect(searchLinkTerm('/search?x=1&q=a%3Db')).toBe('a=b');
    expect(searchLinkTerm('vela://search/')).toBe('');
    expect(searchLinkTerm('vela://search?q=')).toBe('');
  });

  test('other links are not search links', () => {
    for (const link of ['vela://', 'vela:///', '/', 'vela://watch/title-1', '/searches?q=a', '/library/search?q=a']) {
      expect(searchLinkTerm(link)).toBeUndefined();
    }
  });
});

describe('the search field seed', () => {
  test('opens with the opening query, then takes each later seed once', () => {
    expect(fieldSeed('dune', 4, { text: 'old', serial: 4 })).toEqual({ text: 'dune', serial: 1 });
    expect(fieldSeed('dune', 4, { text: 'alien', serial: 5 })).toEqual({ text: 'alien', serial: 2 });
    expect(fieldSeed('dune', 4, { text: 'alien', serial: 7 })).toEqual({ text: 'alien', serial: 4 });
  });
});
