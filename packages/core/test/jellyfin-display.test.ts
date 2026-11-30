import { afterEach, expect, test } from 'bun:test';
import { JellyfinAdapter } from '../src/adapter/jellyfin';
import silo from './fixtures/silo-display.json';
import { FakeCredentials, restoreFetch, routeFetch } from './helpers';

afterEach(restoreFetch);

const movies = silo.views.Items[0]!.Id;
const shows = 'f256b6800bfe4f0e992f7327ab43c4f3';
const other = '680a87d9c84d45a894a49b20ad9b3a0a';
const adapter = () => new JellyfinAdapter('https://media.example', new FakeCredentials());
const responses = {
  'GET /System/Info/Public': { Id: 'server', ProductName: 'Jellyfin Server' },
  'GET /Users/viewer-1/Items': silo.items,
  'GET /Users/viewer-1/Items/Resume': { Items: [] },
  'GET /Shows/NextUp': { Items: [] },
  'GET /Movies/Recommendations': [],
};

// Captured on standalone Silo build 3163 (Jellyfin API 12.1.0), with a generated Movies library.
test('uses the Silo compatibility preferences without treating native section toggles as compatibility settings', async () => {
  for (const [capture, visible] of [[silo.nativeBefore, true], [silo.nativeHidden, true],
    [silo.compatHidden, false], [silo.compatShown, true]] as const) {
    const calls = routeFetch({
      ...responses,
      'GET /Users/Me': capture.user,
      'GET /DisplayPreferences/usersettings': capture.display,
    });
    const client = adapter();
    const home = await client.home();
    expect(home.rows.some(row => row.purpose === 'recentlyAdded')).toBe(visible);
    expect((await client.libraryRows(movies, 'movies')).map(row => row.purpose)).toEqual(visible ? ['recentlyAdded'] : []);
    const display = calls.find(call => call.url.pathname === '/DisplayPreferences/usersettings');
    expect(display?.url.searchParams.get('client')).toBe('emby');
    expect(display?.url.searchParams.get('userId')).toBe('viewer-1');
    expect(calls.filter(call => call.url.pathname === '/Users/viewer-1/Items')).toHaveLength(visible ? 2 : 0);
  }
});

test('uses the configured order, scopes latest to included libraries and limits My Media exclusions to Home', async () => {
  // Jellyfin UserConfiguration and DisplayPreferencesController shapes.
  const calls = routeFetch({
    ...responses,
    'GET /Users/Me': { Configuration: { LatestItemsExcludes: [movies], MyMediaExcludes: [shows], OrderedViews: [shows, movies] } },
    'GET /DisplayPreferences/usersettings': { CustomPrefs: {
      homesection10: 'resume', homesection5: 'nextup', homesection4: 'smalllibrarytiles', homesection2: 'latestmedia',
      homesection3: 'none', homesection9: 'resumeaudio',
    } },
    'GET /Users/viewer-1/Views': { Items: [
      { Id: other, Name: 'Other', CollectionType: 'movies' },
      ...silo.views.Items,
      { Id: shows, Name: 'Shows', CollectionType: 'tvshows' },
    ] },
  });
  const client = adapter();
  const home = await client.home();
  expect(home).toMatchObject({ showHomeMedia: true, homeMediaExcludes: [shows] });
  expect(home.rows.map(row => row.id)).toEqual([`library:${shows}:latest`, `library:${other}:latest`, 'nextup', 'resume']);
  expect(calls.filter(call => call.url.pathname === '/Users/viewer-1/Items').map(call => call.url.searchParams.get('ParentId')))
    .toEqual([shows, other]);
  const first = await client.libraries({ limit: 1 });
  const rest = await client.libraries({ cursor: first.nextCursor, limit: 2 });
  expect([...first.items, ...rest.items].map(library => library.id)).toEqual([shows, movies, other]);
});

test('uses defaults when preferences are missing and honors an explicit empty Home layout', async () => {
  const client = adapter();
  routeFetch({ ...responses, 'GET /Users/Me': {}, 'GET /DisplayPreferences/usersettings': { CustomPrefs: { skipBackLength: '10000' } } });
  expect((await client.rows({ placement: 'home' })).items.map(row => row.id)).toEqual(['resume', 'nextup', 'latest']);
  routeFetch({ ...responses, 'GET /Users/Me': { Configuration: null },
    'GET /DisplayPreferences/usersettings': { CustomPrefs: { homesection0: 'none', homesection1: 'none' } } });
  expect(await client.home()).toMatchObject({ rows: [], heroes: [], showHomeMedia: false });
});
