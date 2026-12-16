import { expect, test } from 'bun:test';
import { card, feedRow } from '../src/discovery/models';
import { libraryExperience, VELA_EXPERIENCES } from '../src/library-presentation';
import { canOpenCard, canOpenExperience, isInteractiveLibrary, visibleHome } from '../src/library-visibility';
import type { HomeModel } from '../src/models';
import { Home, initialHome } from '../src/store/home';
import { manageableLibraries } from '../src/store/library-orders';
import type { Session } from '../src/store/session';
import { idle, StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { Library, Row, Title } from '../src/wire';

const television = { libraryExperiences: { read: false }, clientLaunch: false };
const title = (id: string, fields: Partial<Title> = {}): Title => ({
  id, name: id, kind: 'movie', summary: '', genres: [], artwork: [], ...fields,
});
const novel = title('novel', { media: { class: 'book', role: 'book' } });
const movie = title('movie');
const game = title('game', { clientLaunch: { version: 1 } });
const row = (id: string, titles: Title[], fields: Partial<Row> = {}) => feedRow({
  id, name: id, purpose: 'recentlyAdded', receiptToken: '', continuation: 'exhausted',
  items: titles.map(title => ({ id: title.id, kind: 'title', title, receiptToken: '' })), ...fields,
});
const library = (id: string, fields: Partial<Library> = {}): Library => ({
  id, name: id, kind: 'mixed', artwork: [], browse: {
    sorts: [], defaultSort: 'title', defaultDirection: 'asc', filters: {},
  }, ...fields,
});
const games = library('games', {
  experience: 'watch',
  tabs: [{ id: 'play', label: 'Play', kind: 'library', level: 'game' }],
});

test('uses each experience capability and keeps the existing resolution for legacy and unknown experiences', () => {
  for (const experience of VELA_EXPERIENCES) {
    expect(canOpenExperience({ libraryExperiences: { [experience]: false } }, experience)).toBe(false);
    expect(canOpenExperience(undefined, experience)).toBe(true);
  }
  expect(VELA_EXPERIENCES.filter(experience => canOpenExperience(television, experience))).toEqual(['watch', 'listen', 'gallery', 'live']);
  expect(libraryExperience(library('books', { media: 'book' }), undefined)).toBe('read');
  expect(libraryExperience(library('books', { experience: 'read' }), { available: true })).toBe('read');
  expect(libraryExperience(library('plugin', { experience: 'future-plugin' }), { available: true })).toBe('watch');
  expect(libraryExperience(library('audio', { media: 'audiobook' }), undefined)).toBe('listen');
});

test('interactive games require client launch, while declarative plugin libraries keep their experience', () => {
  expect(isInteractiveLibrary(games)).toBe(true);
  expect(isInteractiveLibrary(library('consoles', { levels: [{ key: 'rom', role: 'game', label: 'Game' }] }))).toBe(true);
  expect(isInteractiveLibrary(library('sports', { experience: 'live' }))).toBe(false);
  expect(canOpenExperience(television, 'watch', isInteractiveLibrary(games))).toBe(false);
  expect(canOpenCard(television, card(game))).toBe(false);
  expect(canOpenCard({ clientLaunch: true }, card(game))).toBe(true);
});

test('filters Home before and after the library list arrives, including mixed rows and linked screens', () => {
  const home: HomeModel = {
    viewer: 'Viewer', viewerAvatar: '', defaultSkinId: '', skins: [],
    hero: [card(novel), card(movie)], heroActions: [], heroPreviewIds: ['novel', 'movie'], previews: [],
    rows: [
      row('reading', [movie], { experience: 'read' }),
      row('books-by-id', [movie], { library: 'books' }),
      row('mixed', [novel, movie, game]),
    ],
    screens: ['books', 'sports'].map(library => ({ id: library, title: library, icon: '', library, page: 'index',
      document: { href: '/screen', renderer: 20 } })),
    surfaces: [], nextCursor: 'more', liveAvailable: true, libraryLiveAvailable: false, aiAvailable: false,
    descriptiveAvailable: false, trailerPreviewAvailable: false,
  };
  expect(visibleHome(home, undefined, new Set())).toBe(home);
  expect(visibleHome(home, { clientLaunch: true, libraryExperiences: { read: true } }, new Set())).toBe(home);
  expect(visibleHome(home, television, new Set()).rows.map(row => row.id)).toEqual(['books-by-id', 'mixed']);
  const visible = visibleHome(home, television, new Set(['books']));
  expect(visible.rows.map(row => [row.id, row.items.map(card => card.id)])).toEqual([['mixed', ['movie']]]);
  expect(visible.hero.map(card => card.id)).toEqual(['movie']);
  expect(visible.heroPreviewIds).toEqual(['movie']);
  expect(visible.screens.map(screen => screen.id)).toEqual(['sports']);
  expect(visible.nextCursor).toBe('more');
  expect(visibleHome(home, { libraryExperiences: { live: false } }, new Set()).liveAvailable).toBe(false);
});

test('the published catalogue skips unsupported destinations across pages', async () => {
  const box = new StateBox({ home: initialHome, libraries: idle(), auth: {} } as unknown as VelaState);
  const session = { onReset() {}, check() {}, epoch: 0, librarySupport: television, async ready() {
    return { images: async () => undefined, adapter: {
      async libraries({ cursor }: { cursor?: string }) {
        return cursor
          ? { items: [library('movies'), library('audio', { media: 'music' }), library('photos', { media: 'photo' })], continuation: 'exhausted' }
          : { items: [library('books', { media: 'book' }), games], continuation: 'more', nextCursor: 'page2' };
      },
    } };
  } };
  const home = new Home(box, session as unknown as Session, () => 640);
  await home.libraries();
  expect(box.get().libraries.load).toBe('ready');
  expect(manageableLibraries(box.get()).map(library => library.id)).toEqual(['movies', 'audio', 'photos']);
  expect([...home.blockedLibraryIds()]).toEqual(['books', 'games']);
});
