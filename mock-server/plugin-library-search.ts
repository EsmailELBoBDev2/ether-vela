import { titles } from '@vela/protocol/fixtures/catalogue';
import type { Library, RowEntry, Title, TitleMedia } from '@vela/protocol/types';

export const pluginLibrarySearch = {
  id: 'games-fixture',
  name: 'Games',
  kind: 'mixed',
  experience: 'watch',
  artwork: [],
  presentation: { card: 'landscape' },
  tabs: [
    { id: 'games', label: 'Games', kind: 'view', level: 'game', layout: 'grid', search: true, searchPlaceholder: 'Search games' },
    { id: 'platforms', label: 'Platforms', kind: 'library', level: 'system' },
  ],
  browse: { sorts: [{ id: 'title', directions: ['asc', 'desc'] }], defaultSort: 'title', defaultDirection: 'asc', filters: {} },
} satisfies Library;

export function pluginLibraryEntries(level?: string): RowEntry[] {
  // The matching games belong to different systems. The matching system name
  // itself must never leak into results from the game level.
  const observatory = titles.find(title => title.id === 'title-1-1')!;
  const game = (id: string, system: TitleMedia['parents']): Title => ({
    ...titles.find(title => title.id === id)!,
    media: { class: 'video', role: 'game', parents: system },
  });
  const cards = level === 'system' ? [{ ...observatory, id: 'orbit-system', name: 'Orbit System' }] : [
    game('title-1-4', [{ id: 'orbit-system', name: 'Orbit System', role: 'collection' }]),
    game('title-1-13', [{ id: 'silence-system', name: 'Silence System', role: 'collection' }]),
    observatory,
  ];
  return cards.map(title => ({
    id: title.id, kind: 'title', title: { ...title, artwork: title.artwork.filter(art => art.kind === 'backdrop') }, receiptToken: '',
  }));
}
