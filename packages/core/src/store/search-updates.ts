import { card } from '../discovery/models';
import type { Images } from '../discovery/artwork';
import type { Card } from '../models';
import type { TypeAheadCard, TypeAheadSource, TypeAheadSourceBatch } from '../wire';

export interface SearchSource extends TypeAheadSource {
  state: 'loading' | TypeAheadSourceBatch['state'];
  items: Card[];
}

export interface SearchUpdates {
  sources: SearchSource[];
  deliveries: ReadonlySet<string>;
}

export function typeAheadCard(item: TypeAheadCard, artWidth: number, images?: Images, dateDisplay?: 'date' | 'year', backdropWidth = artWidth): Card {
  return card({ ...item, summary: '', genres: [], dateDisplay: item.dateDisplay ?? (dateDisplay === 'date' ? 'date' : undefined) }, '', images, artWidth, backdropWidth);
}

/** The local page owns its ranking. Each delivery can fill only its own section. */
export function mergeSearchUpdates(
  current: SearchUpdates, local: readonly Card[], batches: readonly TypeAheadSourceBatch[],
  project: (item: TypeAheadCard) => Card, terminal = false,
): SearchUpdates {
  const seen = new Set(local.map(item => item.id));
  // A local page loaded since the last poll can claim a card from a source.
  let sources = current.sources.map(source => {
    const items = source.items.filter(item => !seen.has(item.id));
    for (const item of items) seen.add(item.id);
    return items.length === source.items.length ? source : { ...source, items };
  });
  const deliveries = new Set(current.deliveries);
  for (const batch of batches) {
    const index = sources.findIndex(source => source.id === batch.sourceId);
    if (index < 0 || deliveries.has(batch.deliveryId)) continue;
    deliveries.add(batch.deliveryId);
    const source = sources[index]!;
    const items = [...source.items];
    for (const hit of batch.items) {
      if (seen.has(hit.id)) continue;
      seen.add(hit.id);
      items.push(project(hit));
    }
    sources[index] = { ...source, state: batch.state, items };
  }
  if (terminal) sources = sources.map(source => source.state === 'loading' ? { ...source, state: 'cancelled' } : source);
  return {
    sources: sources.every((source, index) => source === current.sources[index]) ? current.sources : sources,
    deliveries: deliveries.size === current.deliveries.size ? current.deliveries : deliveries,
  };
}
