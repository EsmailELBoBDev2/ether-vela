import { describe, expect, test } from 'bun:test';
import { createSystemSearch, fieldSeed, searchLinkTerm, viewerSettled, type SearchGate, type ViewerChoice } from '../src/system-search';

const ready: SearchGate = { phase: 'signed-in', interactive: true, viewerSettled: true, pathname: '/' };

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

  test('playback and interactive apps keep the remote: the term is dropped, not kept for later', () => {
    for (const pathname of ['/watch/title-1', '/disc/title-2', '/multiview', '/play/app/counter']) {
      const search = createSystemSearch();
      search.deliver('jaws');
      expect(search.next({ ...ready, pathname })).toBe('drop');
      expect(search.next(ready)).toBeUndefined();
    }
  });

  test('a term during playback is dropped even while waiting for nothing else', () => {
    const search = createSystemSearch();
    search.deliver('first');
    expect(search.next({ ...ready, pathname: '/watch/title-1' })).toBe('drop');
    search.deliver('second');
    expect(search.next(ready)).toEqual({ open: 'second' });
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
      search.next({ phase, interactive: true, pathname, viewerSettled: viewerSettled({ ...settled, ...choice }) });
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
