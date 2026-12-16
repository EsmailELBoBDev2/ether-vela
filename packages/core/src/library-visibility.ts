// Destination visibility is local to the host. Keep the complete catalogue so a feature
// declaration that arrives after /libraries can change how we resolve the same library.
import { classExperience, type VelaExperience } from './library-presentation';
import type { Card, HomeModel } from './models';
import type { VelaPlatform } from './store/platform';
import type { Library } from './wire';

type Support = Pick<VelaPlatform, 'libraryExperiences' | 'clientLaunch'>;

export function canOpenExperience(support: Support | undefined, experience: VelaExperience, interactive = false): boolean {
  return support?.libraryExperiences?.[experience] !== false && (!interactive || support?.clientLaunch !== false);
}

/** Games can use the standard Watch browser with game levels. Other plugin libraries and
 * declarative screens use their normal experience and need no interactive player. */
export function isInteractiveLibrary(library: Pick<Library, 'experience' | 'media' | 'tabs' | 'levels'>): boolean {
  const game = (value: unknown) => value === 'game' || value === 'games';
  return game(library.experience) || game(library.media)
    || library.tabs?.some(tab => game(tab.level)) === true
    || library.levels?.some(level => game(level.key) || game(level.role)) === true;
}

export function canOpenCard(support: Support | undefined, card: Card, blocked?: ReadonlySet<string>): boolean {
  return (!card.libraryId || !blocked?.has(card.libraryId))
    && canOpenExperience(support, classExperience(card.media?.class, card.kind === 'channel' ? 'live' : card.kind), card.interactive);
}

export function visibleHome(home: HomeModel, support: Support | undefined, blocked: ReadonlySet<string>): HomeModel {
  if (!blocked.size && support?.clientLaunch !== false
    && !Object.values(support?.libraryExperiences ?? {}).includes(false)) return home;

  const visibleLibrary = (id: string | undefined) => !id || !blocked.has(id);
  const visibleCard = (card: Card) => canOpenCard(support, card, blocked);
  const liveAvailable = home.liveAvailable && canOpenExperience(support, 'live');
  const rows = home.rows.flatMap(row => {
    const experience = row.experience ?? (row.purpose === 'live' ? 'live' : undefined);
    if (!visibleLibrary(row.library) || (experience && !canOpenExperience(support, experience))
      || (row.role === 'game' && !canOpenExperience(support, 'watch', true))) return [];
    const items = row.items.filter(visibleCard);
    return items.length === row.items.length ? [row] : items.length ? [{ ...row, items }] : [];
  });
  const screens = home.screens.filter(screen => visibleLibrary(screen.library));
  const hero = home.hero.filter(visibleCard);
  if (rows.length === home.rows.length && rows.every((row, index) => row === home.rows[index])
    && hero.length === home.hero.length && screens.length === home.screens.length && liveAvailable === home.liveAvailable) return home;
  const heroIds = new Set(hero.map(card => card.id));
  return { ...home, rows, screens, hero, liveAvailable,
    heroActions: home.heroActions.filter(action => heroIds.has(action.heroId)),
    heroPreviewIds: home.heroPreviewIds.filter(id => heroIds.has(id)) };
}
