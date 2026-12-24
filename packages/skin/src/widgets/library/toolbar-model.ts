import type { LibraryFacet } from '@vela/protocol/types';
import type { LibraryPage } from './model';
import { libraryTabs, msg, type LibraryModel, type Load } from '@vela/core';

/** The toolbar can keep an earlier model for its controls while a different view is read. */
export function libraryTitleTotal(page: LibraryPage | undefined, load: Load): number | undefined {
  if (load !== 'ready' || page?.loading || page?.viewLoad === 'failed' || page?.facetTitle) return undefined;
  return page?.model?.total;
}

/** An explicit server list, including an empty list, always wins over legacy views. */
export function toolbarTabs(page: LibraryPage | undefined) {
  return libraryTabs(page?.model?.tabs)?.filter(tab => tab.kind !== 'live' || page?.liveAvailable) ?? [
    ...(page?.canRecommend ? [{ id: 'recommended', label: 'Recommended' }] : []),
    { id: 'library', label: 'Library' },
    ...(page?.extras?.collectionsAvailable ? [{ id: 'collections', label: 'Collections' }] : []),
    ...(page?.extras?.genres.length ? [{ id: 'genres', label: 'Genres' }] : []),
  ];
}

export function tabSearchEnabled(tab: { kind: string; search?: boolean } | undefined) {
  return !!tab && (tab.search ?? (tab.kind === 'collections' || tab.kind === 'people' || tab.kind === 'live'));
}

/** The facet an opened facet collection (an author, a studio) is: it names the page, so it is
 * neither a removable filter nor counted among the viewer's own. */
export function lockedFacet(page: LibraryPage | undefined): string | undefined {
  if (!page?.facetTitle) return undefined;
  const tab = page.model?.tabs?.find(candidate => candidate.id === page.tabId);
  return tab?.kind === 'collections' ? tab.facet : undefined;
}

/** One filter in force, as a removable chip: what it reads and the `libraryFilter` arg removing it. */
export interface ActiveFilter { key: string; label: string; arg: string }

export function facetLabel(facet: LibraryFacet, id: string, labels: Record<string, Record<string, string>>, fallback = id) {
  return facet.type === 'yearRange' ? id.replace(':', '–') : labels[facet.id]?.[id] ?? fallback;
}

/** The filters in force beyond search and sort, in the order the Filters panel lists them.
 * `labels` names facet values by ID (read from the server's facet pages); an unnamed one shows its ID. */
export function activeFilters(model: LibraryModel | undefined, labels: Record<string, Record<string, string>> = {}, locked?: string): ActiveFilter[] {
  if (!model) return [];
  const out: ActiveFilter[] = [];
  const facets = model.facetFilters ?? {};
  for (const facet of model.facets ?? []) {
    if (facet.id === locked) continue;
    for (const id of facets[facet.id] ?? []) {
      const next = { ...facets, [facet.id]: (facets[facet.id] ?? []).filter(value => value !== id) };
      if (!next[facet.id]!.length) delete next[facet.id];
      out.push({ key: `facet:${facet.id}:${id}`, label: facetLabel(facet, id, labels), arg: `facets|${JSON.stringify(next)}` });
    }
  }
  if (model.kindFilter) out.push({ key: 'kind', label: model.kinds.find(kind => kind.id === model.kindFilter)?.label ?? model.kindFilter, arg: 'kind|' });
  if (model.availabilityFilter) out.push({ key: 'availability', label: msg(model.availabilityFilter === 'waiting' ? 'watchlist.waiting' : 'watchlist.available'), arg: 'availability|' });
  if (model.playedFilter === 'true' || model.playedFilter === 'false') {
    out.push({ key: 'played', label: msg(model.playedFilter === 'true' ? 'library.filter.watched' : 'library.filter.unwatched'), arg: 'played|' });
  }
  if (model.favoriteFilter) out.push({ key: 'favorite', label: msg('library.filter.favorites'), arg: 'favorite|' });
  if (model.genreFilter) out.push({ key: 'genre', label: model.genres.find(genre => genre.id === model.genreFilter)?.label ?? model.genreFilter, arg: 'genre|' });
  if (model.yearFilter > 0) out.push({ key: 'year', label: String(model.yearFilter), arg: 'year|' });
  return out;
}

/** The `libraryFilter` arg clearing every filter at once, keeping only the locked facet. */
export function clearFiltersArg(model: LibraryModel | undefined, locked?: string): string {
  const kept = locked && model?.facetFilters?.[locked] ? { [locked]: model.facetFilters[locked] } : {};
  return `clear|${JSON.stringify(kept)}`;
}

/** Whether the Filters panel has anything to offer this library. */
export function hasFilterControls(model: LibraryModel | undefined, locked?: string): boolean {
  if (!model) return false;
  return (model.canSearch === true && !!model.facets?.some(facet => facet.id !== locked))
    || model.kinds.length > 1 || model.canPlayed || model.canFavorite || model.canAvailability || model.genres.length > 0 || model.canYear;
}

/**
 * How the browse toolbar lays out at a width: `row` puts the tabs (or an opened collection's
 * title), search, Filters, Sort and the count on one row; `stacked` gives the tabs a row over
 * the controls; `phone` also draws Filters and Sort as icons and puts the count in search.
 * A TV always has the room for one row.
 */
export type ToolbarLayout = 'row' | 'stacked' | 'phone';
export function toolbarLayout(width: number, tv: boolean): ToolbarLayout {
  if (tv || width >= 900) return 'row';
  return width >= 600 ? 'stacked' : 'phone';
}

export function toolbarPresentation(width: number, tv: boolean) {
  const layout = toolbarLayout(width, tv);
  const compact = layout === 'phone';
  return {
    layout,
    compact,
    count: compact ? 'search' : 'label',
    jump: compact ? 'sort' : 'toolbar',
  } as const;
}

export function toolbarTabLabel(tab: { id: string; label: string; kind?: string }, compact: boolean) {
  return compact && (tab.kind === 'recommended' || (!tab.kind && tab.id === 'recommended'))
    ? msg('library.view.forYou')
    : tab.label;
}

export const TAB_SEGMENT = { inset: 3, gap: 2, padding: 5, border: 1 };

/** Equal segments need room for the widest natural label in each slot, in both weights. Until
 * every label has been measured, the scrolling row can already show the real tabs. */
export function toolbarTabMode(compact: boolean, width: number, labels: readonly (number | undefined)[]): 'segmented' | 'scroll' {
  if (!compact || !labels.length) return 'scroll';
  const { inset, gap, padding, border } = TAB_SEGMENT;
  const slot = (width - 2 * (inset + border) - gap * (labels.length - 1)) / labels.length;
  return labels.every(label => label !== undefined && Math.ceil(label) + 2 * padding <= slot) ? 'segmented' : 'scroll';
}
